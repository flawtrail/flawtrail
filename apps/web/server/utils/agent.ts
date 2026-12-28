import { NARRATIVE_KEYS, OPEN_ENGAGEMENTS, emptyFields, findingRef, findingTodos, isAway, severityFromScore, type DocNode, type FindingField, type NarrativeField, type Severity, type TokenRight } from "@flawtrail/core";
import { findingFieldsFor, publicOrigin, todoWordsNow, type Engagement, type Finding, type FindingTemplate, type Prisma } from "@flawtrail/db";
import { normalizeDocument } from "@flawtrail/editor/collab";
import type { ActivityInput } from "./activity";
import type { EngagementAccess } from "./access";
import type { SessionUser } from "./auth";
import {
  AgentInputError,
  cleanCwe,
  decodeAgentImage,
  httpUrls,
  mergeAffectedLists,
  type AgentEvidenceInput,
  type AgentFindingInput,
  type AgentNewEngagementInput,
  type AgentReportInput,
  type agentCommentSchema,
  type agentEvidenceBatchSchema,
  type agentImportSchema,
  type agentNoteSchema,
} from "./agent-tools";
import type { z } from "zod";

// What agents (and scripts with an API token) can do, shared by the REST API
// under /api/v1 and the MCP endpoint at /api/mcp. Agents work only inside
// engagements they are members of, or that the person who connected or owns them
// let them in to, and do what their key allows (agent-rights.ts). Everything they
// write lands as a triage item or a journal entry for a human to review; they
// never touch released findings or remediation. What they may change about a finding
// that is there already is in agent-edit.ts, and what they may write in the report around
// the findings in agent-report.ts. What they can't place goes to the shared inbox
// (utils/inbox.ts).
//
// A tool or an API key that writes in somebody's name (writerOf) is the
// exception: what it sends is that person's own work, under the rules for what
// they do in the app.
//
// Writes return `audit` (what to record); the routes call recordActivity, so
// the record carries the token that was used.

/** `actor`: only when it isn't the agent itself. */
export type AgentAudit = Omit<ActivityInput, "actor"> & { actor?: SessionUser };

const OPEN_STATUSES = new Set<string>(OPEN_ENGAGEMENTS);
/** People can also write in one that was delivered, until it is closed. */
const takesWork = (agent: SessionUser, status: string) => (agent.actsFor?.direct ? !isClosedEngagement(status) : OPEN_STATUSES.has(status));

/** What a program reads, so it is English for everybody. `data` goes along with it. */
export function agentError(status: number, message: string, data?: object): never {
  throw createError({ statusCode: status, statusMessage: message, ...(data && { data }) });
}

/** Turn an AgentInputError from the pure helpers into a 400. */
function input<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof AgentInputError) agentError(400, e.message);
    throw e;
  }
}

/** The engagement as this agent sees it; 404 when it can't. `right`: what it is about to do there. `what`: what was asked for, when that is something in it. */
export async function agentEngagement(agent: SessionUser, id: string, right?: TokenRight, what = "That engagement"): Promise<EngagementAccess> {
  const e = await prisma.engagement.findUnique({ where: { id } });
  const access = e ? await engagementAccessFor(agent, e) : null;
  if (!e || !access || access.view !== "full") return notFound(what);
  if (isAway(e.lock)) lockedAway(e);
  if (right) {
    assertAgentMay(agent, right);
    await assertAgentCanWrite(agent, access, e);
    if (agent.actsFor?.everywhere && !isOwnKey(agent)) await joinTeam(agent, id);
  }
  return access;
}

/** An agent or app that was let in everywhere is on the team from the first thing it does there, so that the others see who works with them. */
async function joinTeam(agent: SessionUser, engagementId: string) {
  const { count } = await prisma.engagementMember.createMany({ data: { engagementId, userId: agent.id, role: "agent" }, skipDuplicates: true });
  if (count) await recordActivity(null, { actor: agent, action: "updated_team", entityType: "engagement", entityId: engagementId, engagementId, metadata: { added: [agent.name] } });
}

export async function assertAgentCanWrite(agent: SessionUser, access: EngagementAccess, e: Engagement) {
  if (!access.role) agentError(403, "Only members of the engagement can submit work to it.");
  if (e.lock) agentError(409, lockWords(e.lock)!);
  if (!takesWork(agent, e.status)) agentError(409, `This engagement is ${e.status}: it no longer takes new work.`);
  const person = writerOf(agent);
  if (person && !(await engagementAccessFor(person, e))?.canWrite) agentError(403, `${person.name} can't write in this engagement.`);
}

// ---------------------------------------------------------------------------
// Reads

export async function listEngagementsFor(agent: SessionUser, includeClosed = false) {
  const where: Prisma.EngagementWhereInput = {
    ...fullScope(agent),
    ...(includeClosed ? {} : { status: { in: [...OPEN_STATUSES] } }),
  };
  const rows = await prisma.engagement.findMany({
    where,
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      code: true,
      title: true,
      type: true,
      status: true,
      lock: true,
      startDate: true,
      endDate: true,
      members: { where: { userId: agent.id }, select: { role: true } },
      systems: { select: { system: { select: { key: true, name: true } } } },
    },
  });
  return rows.map((e) => ({
    id: e.id,
    code: e.code,
    title: e.title,
    type: e.type,
    status: e.status,
    /** Nothing in it can be read until somebody unlocks it with its passphrase. */
    lockedAway: isAway(e.lock),
    startDate: e.startDate?.toISOString() ?? null,
    endDate: e.endDate?.toISOString() ?? null,
    myRole: needsNoTeam(agent) ? "agent" : (e.members[0]?.role ?? null),
    systems: e.systems.map((s) => s.system),
    acceptsSubmissions: takesWork(agent, e.status) && (needsNoTeam(agent) || !!e.members[0]),
  }));
}

export async function engagementBrief(agent: SessionUser, id: string) {
  const access = await agentEngagement(agent, id);
  const e = await prisma.engagement.findUniqueOrThrow({
    where: { id },
    include: {
      vendor: { select: { name: true } },
      scope: { orderBy: [{ order: "asc" }, { createdAt: "asc" }], include: { system: { select: { key: true } } } },
      systems: { include: { system: { select: { id: true, key: true, name: true, kind: true, url: true, environment: true, criticality: true } } } },
      members: { include: { user: { select: { name: true, kind: true } } } },
    },
  });
  const [leads, templates, findings, more] = await Promise.all([
    openLeads(id),
    prisma.findingTemplate.findMany({ where: { archived: false }, orderBy: [{ category: "asc" }, { title: "asc" }], select: { id: true, title: true, category: true, severity: true, cwe: true } }),
    prisma.finding.findMany({
      where: { engagementId: id, state: { not: "dismissed" } },
      orderBy: [{ number: "asc" }, { createdAt: "asc" }],
      take: 500,
      select: { id: true, number: true, title: true, severity: true, state: true, source: true, fingerprint: true, affected: true, system: { select: { key: true } } },
    }),
    findingFieldsFor(prisma, e),
  ]);
  const scope = (inScope: boolean) => e.scope.filter((s) => s.inScope === inScope).map((s) => ({ kind: s.kind, value: s.value, notes: s.notes, system: s.system?.key ?? null }));
  return {
    id: e.id,
    code: e.code,
    title: e.title,
    type: e.type,
    status: e.status,
    summary: e.summary,
    testPeriod: { start: e.startDate?.toISOString() ?? null, end: e.endDate?.toISOString() ?? null },
    vendor: e.vendor?.name ?? null,
    myRole: access.role,
    acceptsSubmissions: takesWork(agent, e.status) && !!access.role && can(agent, "agent.submit"),
    rules: `Test only the in-scope targets, never the out-of-scope ones, and only during the test period. ${agent.actsFor?.direct ? `Submitted findings become drafts of ${agent.actsFor.name}.` : "Submitted findings go to triage for a human to review."}`,
    scope: { in: scope(true), out: scope(false) },
    systems: e.systems.map((s) => s.system),
    team: e.members.map((m) => ({ name: m.user.name, role: m.role, kind: m.user.kind })),
    templates,
    openLeads: leads,
    findingFields: more.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(f.type === "select" && { options: f.options }), required: f.required, help: f.help })),
    findings: findings.map((f) => ({
      id: f.id,
      ref: f.number ? findingRef(f.number) : null,
      title: f.title,
      severity: f.severity,
      state: f.state,
      source: f.source,
      system: f.system?.key ?? null,
      fingerprint: f.fingerprint,
      affected: f.affected.slice(0, 20),
    })),
  };
}

export async function agentListFindings(agent: SessionUser, engagementId: string, state?: string) {
  await agentEngagement(agent, engagementId);
  const rows = await prisma.finding.findMany({
    where: { engagementId, ...(state ? { state } : {}) },
    orderBy: [{ number: "asc" }, { createdAt: "asc" }],
    take: 1000,
    select: findingListSelect,
  });
  const may = await standingsIn(agent, engagementId, rows.map((f) => f.id));
  return rows.map((f) => ({ ...findingListItem(f, "full"), ...may.get(f.id) }));
}

/** One finding as a tool works with it: its text as Markdown, its evidence by name, and what was said about it. */
export async function agentReadFinding(agent: SessionUser, id: string) {
  await collabRooms.flush(`finding:${id}`);
  const f = await prisma.finding.findUnique({
    where: { id },
    include: {
      system: { select: { key: true, name: true } },
      createdBy: { select: { name: true, kind: true } },
      evidence: { orderBy: [{ order: "asc" }, { createdAt: "asc" }], select: { id: true, kind: true, caption: true, internal: true, createdAt: true, createdById: true, tokenId: true, asset: { select: { originalName: true, size: true } } } },
      threads: { select: { visibility: true, resolved: true, quote: true, comments: { select: { id: true, body: true, from: true, createdAt: true, author: { select: { name: true, kind: true } } } } } },
    },
  });
  if (!f) return notFound("That finding");
  await agentEngagement(agent, f.engagementId, undefined, "That finding");
  const may = (await standingsIn(agent, f.engagementId, [f.id])).get(f.id)!;
  const words = await todoWordsNow(prisma);
  const comments = f.threads.flatMap((t) => t.comments.map((c) => ({ ...c, thread: t }))).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return {
    id: f.id,
    engagementId: f.engagementId,
    ref: f.number ? findingRef(f.number) : null,
    title: f.title,
    severity: f.severity,
    cvss: cvssOf(f),
    cwe: f.cwe,
    owasp: f.owasp,
    /** Where it is in the review, and since it was released, where it is with its owners. */
    state: f.state,
    status: f.status,
    system: f.system,
    affected: f.affected,
    references: f.references,
    tags: f.tags,
    fields: f.fields,
    ...(Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, textForAgent(f[k] as DocNode | null).markdown])) as Record<NarrativeField, string>),
    /** What is still to be written in it. */
    todos: findingTodos(f, words).map(({ section, text }) => ({ section, text })),
    /** What update_finding needs to know which text it is about, and what it takes from this agent now. */
    revision: revisionOf(f),
    ...may,
    evidence: f.evidence.map((e) => ({ id: e.id, kind: e.kind, caption: e.caption, fileName: e.asset?.originalName ?? null, fileSize: e.asset?.size ?? null, internal: e.internal, createdAt: e.createdAt.toISOString(), canUpdate: canCorrect(agent, f, e) })),
    /** The oldest first. `from`: who wrote it in another system, when a plugin brought it here. */
    comments: comments.map((c) => ({ id: c.id, visibility: c.thread.visibility, by: c.author, from: c.from || null, about: c.thread.quote || null, resolved: c.thread.resolved, text: c.body, createdAt: c.createdAt.toISOString() })),
    source: f.source,
    fingerprint: f.fingerprint,
    createdBy: f.createdBy,
    createdAt: f.createdAt.toISOString(),
    releasedAt: f.releasedAt?.toISOString() ?? null,
  };
}

// ---------------------------------------------------------------------------
// Making engagements

export async function agentCreateEngagement(agent: SessionUser, body: AgentNewEngagementInput) {
  const person = await plannerFor(agent);
  await throttleKey(`new-engagement:${agent.id}`, { limit: 60, windowMs: 60 * 60_000, lockMs: 60_000 });
  // Somebody sits beside an app. A script has its owner.
  const them = agent.actsFor?.via === "app" ? "the user" : person.name;
  const { scope, customer, startDate, endDate, ...b } = body;
  const made = await createEngagement(person, { ...newEngagementSchema.parse(b), startDate: startDate ? new Date(startDate) : null, endDate: endDate ? new Date(endDate) : null, customerId: await customerCalled(person, customer) }, { by: { agent, scope } });
  return {
    engagementId: made.id,
    code: made.code,
    title: body.title,
    status: "planned",
    lead: person.name,
    // Without the server's own address it is only the path: it is made by now, and an error would make a second one.
    url: `${publicOrigin() ?? ""}/engagements/${made.id}`,
    message: `Made ${made.code}. ${scope.length ? `Show ${them} the scope you gave it` : body.type === "bug_bounty" ? `Read the programme's rules, tell ${them} what you will test` : `It has no scope yet: ask ${them} to add it`}, and wait for their yes before you test anything.`,
    audit: { ...made.audit, ...(writerOf(agent) && { actor: writerOf(agent)! }) } satisfies AgentAudit,
  };
}

/** The customer somebody means. As in the app, whoever tests for customers has to say which. */
async function customerCalled(person: SessionUser, called: string | undefined): Promise<string | null> {
  if (called?.toLowerCase() === OWN) return null;
  const theirs: Prisma.CustomerWhereInput = { AND: [{ archived: false }, customerScope(person)] };
  if (!called) {
    if (await prisma.customer.count({ where: theirs })) agentError(400, 'customer: say who it is for. Send the name or key of the customer, or "own" for the organisation itself. Ask when you don\'t know.');
    return null;
  }
  const same = { equals: called, mode: "insensitive" as const };
  const found = await prisma.customer.findMany({ where: { AND: [theirs, { OR: [{ key: same }, { name: same }] }] }, take: 2, select: { id: true } });
  if (found.length !== 1) agentError(400, `customer: ${found.length ? "more than one is" : "none is"} called "${called.slice(0, 60)}". Ask for its key.`);
  return found[0]!.id;
}

// ---------------------------------------------------------------------------
// Writes

/** Evidence rows from agent input; images are stored first (outside any transaction). */
async function evidenceRows(agent: SessionUser, list: AgentEvidenceInput[], startOrder: number): Promise<Prisma.InboxEvidenceCreateManyItemInput[]> {
  const rows: Prisma.InboxEvidenceCreateManyItemInput[] = [];
  for (const [k, ev] of list.entries()) {
    const base = { caption: ev.caption.trim(), internal: ev.internal, order: startOrder + k };
    if ((ev.kind === "image" && ev.fileId) || ev.kind === "file") {
      if (!ev.fileId) agentError(400, `evidence.${k}.fileId: send the file first, get_upload_address says how.`);
      await assertEvidence(agent.id, [evidenceSchema.parse({ kind: ev.kind, assetId: ev.fileId })]);
      if (ev.fileName) await renameEvidence(ev.fileId, ev.fileName);
      rows.push({ ...base, kind: ev.kind, assetId: ev.fileId, body: ev.kind === "file" ? ev.body : "" });
    } else if (ev.kind === "image") {
      if (!ev.imageBase64) agentError(400, `evidence.${k}.fileId: send the picture first, get_upload_address says how.`);
      const buf = input(() => decodeAgentImage(ev.imageBase64!));
      // As evidence: only people who can read the finding get the file.
      const asset = await storeAsset(buf, { kind: "evidence", originalName: ev.fileName ?? "screenshot", userId: agent.id });
      rows.push({ ...base, kind: "image", assetId: asset.id });
    } else if (ev.kind === "http") {
      if (!ev.request.trim() && !ev.response.trim()) agentError(400, `evidence.${k}: http evidence needs a request or a response.`);
      rows.push({ ...base, kind: "http", request: ev.request, response: ev.response, body: ev.body });
    } else {
      if (!ev.body.trim()) agentError(400, `evidence.${k}.body: ${ev.kind} evidence needs a body.`);
      rows.push({ ...base, kind: ev.kind, body: ev.body });
    }
  }
  return rows;
}

const by = (author: SessionUser, rows: Prisma.InboxEvidenceCreateManyItemInput[]): Prisma.EvidenceCreateManyFindingInput[] => rows.map((r) => ({ ...r, createdById: author.id, tokenId: author.tokenId }));

/** What an agent wrote about a finding, as the columns of one. A template fills in what it left out. */
function agentWriteUp(body: Omit<AgentFindingInput, "templateId" | "fields" | "teamNote">, template: FindingTemplate | null = null) {
  const cvss = cvssUpdate(body.cvssVector?.trim() || template?.cvssVector || "");
  const score = "cvssScore" in cvss ? cvss.cvssScore : null;
  const severity: Severity = body.severity ?? (score != null ? (severityFromScore(score) ?? "medium") : ((template?.severity as Severity | undefined) ?? "medium"));
  const narrative = Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, input(() => agentNarrative(body[k], k)) ?? (template?.[k] as DocNode | null | undefined) ?? null])) as Record<NarrativeField, DocNode | null>;
  return {
    narrative,
    columns: {
      ...cvss,
      ...(Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, narrative[k] ?? undefined])) as Record<NarrativeField, Prisma.InputJsonValue | undefined>),
      title: body.title,
      severity,
      cwe: cleanCwe(body.cwe ?? template?.cwe),
      owasp: (body.owasp ?? template?.owasp ?? "").trim(),
      affected: mergeAffectedLists([], body.affected).list,
      references: httpUrls(body.references.length ? body.references : (template?.references ?? [])),
    },
  };
}

/** The extra fields, by the keys that get_engagement gave. One that doesn't exist is a mistake the agent can fix. */
export function knownFields<T>(defs: FindingField[], sent: Record<string, T>): Record<string, T> {
  const unknown = Object.keys(sent).filter((k) => !defs.some((d) => d.key === k));
  if (unknown.length) agentError(400, `fields: ${unknown.slice(0, 5).join(", ")} ${unknown.length === 1 ? "isn't a field" : "aren't fields"} of findings here. ${defs.length ? `Use ${defs.map((d) => d.key).join(", ")}.` : "There are none."}`.slice(0, 400));
  return sent;
}

export async function resolveSystem(engagementId: string, ref: string | undefined): Promise<string | null> {
  const linked = await prisma.engagementSystem.findMany({ where: { engagementId }, select: { system: { select: { id: true, key: true, name: true } } } });
  if (!ref) return linked.length === 1 ? linked[0]!.system.id : null;
  const said = ref.trim().toLowerCase();
  const called = linked.filter((l) => l.system.name.toLowerCase() === said);
  // Two can have the same name. The key says which.
  const hit = linked.find((l) => l.system.id === ref || l.system.key.toLowerCase() === said) ?? (called.length === 1 ? called[0] : undefined);
  if (!hit) agentError(400, `system: "${ref.slice(0, 60)}" isn't part of this engagement. Use one of: ${linked.map((l) => l.system.key).join(", ") || "(none)"}.`);
  return hit.system.id;
}

/** Whether what was sent for a finding that is there already says something else than that does. */
function saysMore(there: Pick<Finding, "title" | NarrativeField>, sent: { title: string } & Partial<Record<NarrativeField, unknown>>): boolean {
  if (sent.title !== there.title) return true;
  return NARRATIVE_KEYS.some((k) => {
    const doc = input(() => agentNarrative(sent[k], k));
    return !!doc && JSON.stringify(doc) !== JSON.stringify(normalizeDocument(there[k]));
  });
}

export interface SubmitResult {
  findingId: string;
  engagementId: string;
  merged: boolean;
  state: string;
  ref: string | null;
  addedAffected: number;
  addedEvidence: number;
  /** For update_finding. */
  revision: string;
  message: string;
  audit: AgentAudit;
}

export async function submitFinding(agent: SessionUser, engagementId: string, body: AgentFindingInput): Promise<SubmitResult> {
  const access = await agentEngagement(agent, engagementId, "findings");
  const e = access.engagement;
  const person = writerOf(agent);
  const note = async (id: string) => body.teamNote && void (await commentOn({ id, engagementId }, person ?? agent, body.teamNote));

  // A repeat sighting: add what's new to the finding that is still being worked on.
  if (body.fingerprint) {
    const known = await prisma.finding.findMany({
      where: { engagementId, fingerprint: body.fingerprint, state: { not: "dismissed" } },
      orderBy: [{ releasedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      take: 20,
      omit: { yjsState: true, plainText: true },
      include: { _count: { select: { evidence: true } } },
    });
    const open = known.find((f) => !f.releasedAt && UNCHECKED_STATES.includes(f.state));
    const existing = open ?? known[0];
    if (existing) {
      const base = { findingId: existing.id, engagementId, merged: true, state: existing.state, ref: existing.number ? findingRef(existing.number) : null };
      // What a person approved stays as it was when they did.
      if (!open) {
        await note(existing.id);
        return {
          ...base,
          addedAffected: 0,
          addedEvidence: 0,
          revision: revisionOf(existing),
          message: `This issue was already reported and ${existing.releasedAt ? "released to its owners" : "is in review or approved"}; nothing was changed. Write a comment on it if you found it somewhere new.`,
          audit: { action: "agent_submitted_finding", entityType: "finding", entityId: existing.id, engagementId, findingId: existing.id, systemId: existing.systemId, metadata: { title: existing.title, merged: true, changed: false } },
        };
      }
      const affected = mergeAffectedLists(existing.affected, body.affected);
      const evidence = await evidenceRows(agent, body.evidence.slice(0, Math.max(0, 50 - existing._count.evidence)), existing._count.evidence);
      await addToFinding(agent, existing.id, affected.added ? affected.list : null, evidence, UNCHECKED);
      await note(existing.id);
      const now = await prisma.finding.findUniqueOrThrow({ where: { id: existing.id } });
      return {
        ...base,
        addedAffected: affected.added,
        addedEvidence: evidence.length,
        revision: revisionOf(now),
        message: `Merged into the existing finding with the same fingerprint: ${affected.added} new affected, ${evidence.length} new evidence.${saysMore(now, body) ? " The text wasn't changed. Use update_finding to change it." : ""}`,
        audit: {
          ...(person ? { actor: person, action: "added_evidence" } : { action: "agent_submitted_finding" }),
          entityType: "finding",
          entityId: existing.id,
          engagementId,
          findingId: existing.id,
          systemId: existing.systemId,
          metadata: { title: existing.title, merged: true, affected: affected.added, evidence: evidence.length },
        },
      };
    }
  }

  const template = body.templateId ? await prisma.findingTemplate.findFirst({ where: { id: body.templateId, archived: false } }) : null;
  if (body.templateId && !template) agentError(400, "templateId: no such finding template.");

  const { narrative, columns } = agentWriteUp(body, template);
  const { severity, affected } = columns;
  const defs = (await findingFieldsFor(prisma, e)).fields;
  const fields = mergeFields(defs, {}, knownFields(defs, body.fields ?? {}));
  const empty = emptyFields(defs, fields);
  const systemId = await resolveSystem(engagementId, body.system);
  const evidence = await evidenceRows(agent, body.evidence, 0);
  const toFill = empty.length ? ` Still to be filled in${person ? "" : " by them"}: ${empty.map((d) => d.label).join(", ")}. Next time, send it in fields when you know it.` : "";

  if (person) {
    const made = await prisma.$transaction((tx) =>
      createFinding(tx, {
        ...columns,
        engagementId,
        userId: person.id,
        systemId,
        fields: fields as Prisma.InputJsonObject,
        narrative,
        tags: template?.tags ?? [],
        source: "manual",
        sourceDetail: agent.actsFor!.app,
        fingerprint: body.fingerprint,
        templateId: template?.id ?? null,
        evidence: by(person, evidence),
      }),
    );
    await note(made.id);
    const ref = findingRef(made.number!);
    return {
      findingId: made.id,
      engagementId,
      merged: false,
      state: made.state,
      ref,
      addedAffected: affected.length,
      addedEvidence: evidence.length,
      revision: revisionOf(made),
      message: `Saved as your draft ${ref} in ${e.code}.${toFill}`,
      audit: { actor: person, action: "created_finding", entityType: "finding", entityId: made.id, engagementId, findingId: made.id, systemId, metadata: { number: made.number, title: made.title, severity, evidence: evidence.length, affected: affected.length } },
    };
  }

  const f = await prisma.finding.create({
    data: {
      engagementId,
      number: null,
      systemId,
      ...columns,
      fields: fields as Prisma.InputJsonObject,
      ...narrativeFacts(narrative, await todoWordsNow(prisma)),
      state: "triage",
      source: "agent",
      sourceDetail: agent.name.slice(0, 200),
      fingerprint: body.fingerprint || null,
      templateId: template?.id ?? null,
      createdById: agent.id,
      lastEditedById: agent.id,
      ...(evidence.length ? { evidence: { createMany: { data: by(agent, evidence) } } } : {}),
    },
  });
  await note(f.id);
  return {
    findingId: f.id,
    engagementId,
    merged: false,
    state: f.state,
    ref: null,
    addedAffected: affected.length,
    addedEvidence: evidence.length,
    revision: revisionOf(f),
    message: `Submitted to the triage queue of ${e.code}. A tester will review it. Until then you can correct it with update_finding.${toFill}`,
    audit: { action: "agent_submitted_finding", entityType: "finding", entityId: f.id, engagementId, findingId: f.id, systemId, metadata: { title: body.title, severity, evidence: evidence.length, affected: affected.length } },
  };
}

/** Somebody has read it as it is, or is doing so. */
const checked = (f: { state: string }) => !UNCHECKED_STATES.includes(f.state);
/** What an agent may change: what it submitted, and what nobody has accepted yet. */
const itsOwn = (agent: SessionUser, f: { state: string; createdById: string | null }) => f.createdById === agent.id || f.state === "triage";

/** `affected`: all of them, when there are new ones. `where`: only as long as this is so. */
async function addToFinding(agent: SessionUser, id: string, affected: string[] | null, evidence: Prisma.InboxEvidenceCreateManyItemInput[], where: Prisma.FindingWhereInput = {}): Promise<string[]> {
  const author = writerOf(agent) ?? agent;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.finding.updateMany({ where: { id, AND: where }, data: { updatedAt: new Date() } });
    if (!count) agentError(409, "Somebody changed this finding just now. Try again.");
    if (affected) await versionsAround(tx, id, author, writerOf(agent) ? agent.actsFor!.app : "", () => tx.finding.update({ where: { id }, data: { affected, lastEditedAt: new Date(), lastEditedById: author.id } }));
    if (!evidence.length) return [];
    return (await tx.evidence.createManyAndReturn({ data: by(author, evidence).map((e) => ({ ...e, findingId: id })), select: { id: true } })).map((e) => e.id);
  });
}

/** A finding in an engagement that this agent works in, with the person it writes in the name of. */
export async function findingAtWork(agent: SessionUser, findingId: string, right: TokenRight = "findings") {
  const f = await prisma.finding.findUnique({ where: { id: findingId }, include: { _count: { select: { evidence: true } } } });
  if (!f) {
    const away = await lockedFindingFor(agent, findingId);
    if (away) lockedAway(away);
    return notFound("That finding");
  }
  await agentEngagement(agent, f.engagementId, right, "That finding");
  return { ...f, person: writerOf(agent) };
}

/**
 * A finding that an agent can change something about: one it submitted or one in triage, until somebody has checked it.
 * With `forProof`, any in the engagement until its owners have it. In somebody's name, any that they can edit.
 */
export async function agentFinding(agent: SessionUser, findingId: string, { forProof = false } = {}) {
  const f = await findingAtWork(agent, findingId);
  if (f.person) {
    if (!(await findingAccessFor(f.person, f))?.canEdit) agentError(403, `${f.person.name} can't change this finding.`);
  } else if (f.releasedAt) agentError(409, "This finding was released to its owners and can't be changed. Write a comment instead.");
  if (f.state === "dismissed") agentError(409, "This finding was dismissed.");
  if (!f.person && !forProof) {
    if (!itsOwn(agent, f)) agentError(403, "You can add this only to findings you submitted or ones still in triage. Use update_finding for what is still empty in this one, or write a comment.");
    if (checked(f)) agentError(409, "This finding is in review or approved, so it can't be changed. Write a comment instead.");
  }
  return f;
}

export async function addEvidence(agent: SessionUser, findingId: string, body: z.infer<typeof agentEvidenceBatchSchema>) {
  const { person, ...f } = await agentFinding(agent, findingId, { forProof: true });
  // What was checked stays as it was: a person decides whether this goes with it.
  const beside = !person && checked(f);
  if (beside && body.affected.length) agentError(409, "This finding is in review or approved, so what it affects can't be changed. Leave out affected, and say it in a comment.");
  if (f._count.evidence + body.evidence.length > 50) agentError(409, "This finding already has a lot of evidence. Write a comment instead.");
  const affected = mergeAffectedLists(f.affected, body.affected);
  const rows = await evidenceRows(agent, body.evidence, f._count.evidence);
  const evidenceIds = await addToFinding(agent, f.id, !affected.added ? null : affected.list, beside ? rows.map((r) => ({ ...r, internal: true })) : rows, person ? undefined : beside ? { releasedAt: null } : UNCHECKED);
  return {
    findingId: f.id,
    addedEvidence: rows.length,
    addedAffected: affected.added,
    evidenceIds,
    ...(beside && { message: "This finding is in review or approved, so what you added is internal for now. A person decides whether it goes in the report." }),
    audit: {
      ...(person ? { actor: person, action: "added_evidence" as const } : { action: "agent_added_evidence" as const }),
      entityType: "finding",
      entityId: f.id,
      engagementId: f.engagementId,
      findingId: f.id,
      systemId: f.systemId,
      metadata: { title: f.title, evidence: rows.length, affected: affected.added },
    } satisfies AgentAudit,
  };
}

/** What only the team reads. An agent can't start or answer a conversation with the owners. */
async function commentOn(f: { id: string; engagementId: string }, author: SessionUser, text: string) {
  return prisma.commentThread.create({
    data: { engagementId: f.engagementId, findingId: f.id, visibility: "internal", createdById: author.id, comments: { create: { authorId: author.id, body: text } } },
    select: { id: true, comments: { select: { id: true, createdAt: true } } },
  });
}

export async function addComment(agent: SessionUser, findingId: string, body: z.infer<typeof agentCommentSchema>) {
  const { person, ...f } = await findingAtWork(agent, findingId);
  if (person && !(await findingAccessFor(person, f))?.canComment) agentError(403, `${person.name} can't comment on this finding.`);
  const { id: thread, comments } = await commentOn(f, person ?? agent, body.text);
  return {
    commentId: comments[0]!.id,
    findingId: f.id,
    visibility: "internal" as const,
    createdAt: comments[0]!.createdAt.toISOString(),
    audit: {
      ...(person && { actor: person }),
      action: "commented",
      entityType: "finding",
      entityId: f.id,
      engagementId: f.engagementId,
      findingId: f.id,
      systemId: f.systemId,
      metadata: { number: f.number, title: f.title, visibility: "internal", thread, comment: comments[0]!.id },
    } satisfies AgentAudit,
  };
}

export async function logNote(agent: SessionUser, engagementId: string, body: z.infer<typeof agentNoteSchema>) {
  await agentEngagement(agent, engagementId, "log");
  const findingId = await findingOfNote(engagementId, body.findingId);
  const person = writerOf(agent);
  const note = await prisma.engagementNote.create({ data: { engagementId, authorId: (person ?? agent).id, kind: person ? "note" : "agent_log", body: body.body, findingId } });
  return {
    noteId: note.id,
    createdAt: note.createdAt.toISOString(),
    audit: { ...(person ? { actor: person, action: "added_note" as const } : { action: "agent_logged" as const }), entityType: "engagement", entityId: engagementId, engagementId, findingId, metadata: { chars: body.body.length } } satisfies AgentAudit,
  };
}

/** Import a scan for an agent: same as the browser upload, after the agent checks. */
export async function agentImport(agent: SessionUser, engagementId: string, body: z.infer<typeof agentImportSchema>) {
  await agentEngagement(agent, engagementId, "imports");
  const person = writerOf(agent);
  // What a scanner found waits in triage either way, as when somebody imports it in the browser.
  const { audit, ...done } = await runImport({ engagementId, user: person ?? agent, fileName: body.fileName, text: body.content, tool: body.tool, includeInformational: body.includeInformational });
  return {
    ...done,
    ...(!audit && { message: done.unchanged ? "Nothing in it is new: all of it is in this engagement already. The import left no record." : "There was nothing in it to import. The import left no record." }),
    audit: audit && ({ ...audit, ...(person && { actor: person }) } satisfies AgentAudit),
  };
}

// ---------------------------------------------------------------------------
// The shared inbox

export interface ReportResult {
  reportId: string;
  merged: boolean;
  state: string;
  /** For update_inbox_report. */
  revision: string;
  addedAffected: number;
  addedEvidence: number;
  message: string;
  audit: AgentAudit;
}

/** Where it belongs, as far as somebody without access to it can say. A system nobody knows by that name is still a lead for whoever sorts it. */
export async function inboxPlace(system: string | null | undefined, hint: string) {
  const wanted = system?.trim();
  const known = wanted ? await prisma.system.findFirst({ where: { archived: false, OR: [{ id: wanted }, { key: { equals: wanted, mode: "insensitive" } }, { name: { equals: wanted, mode: "insensitive" } }] }, select: { id: true } }) : null;
  return { systemId: known?.id ?? null, hint: [wanted && !known ? `System: ${wanted}` : "", hint].filter(Boolean).join("\n") };
}

/** Report something without an engagement. The same fingerprint from the same agent is one report. */
export async function reportToInbox(agent: SessionUser, body: AgentReportInput): Promise<ReportResult> {
  assertAgentMay(agent, "findings");
  const { columns } = agentWriteUp(body);
  const fingerprint = body.fingerprint || null;
  const audit = (id: string, metadata: Record<string, unknown>): AgentAudit => ({ action: "reported_finding", entityType: "inbox", entityId: id, metadata: { title: body.title, ...metadata } });

  const before = fingerprint ? await prisma.inboxItem.findUnique({ where: { reporterId_fingerprint: { reporterId: agent.id, fingerprint } }, include: { _count: { select: { evidence: true } } } }) : null;
  if (before) {
    const same = { reportId: before.id, merged: true, state: before.state, revision: String(before.revision) };
    const unchanged = (message: string): ReportResult => ({ ...same, addedAffected: 0, addedEvidence: 0, message, audit: audit(before.id, { merged: true, changed: false }) });
    if (before.state === "dismissed") return unchanged(`You reported this before and it was dismissed${before.reason ? `: ${before.reason}` : "."} Nothing was changed.`);
    if (before.state === "accepted") return unchanged("You reported this before and it was accepted. Nothing was changed.");
    const affected = mergeAffectedLists(before.affected, body.affected);
    const evidence = await evidenceRows(agent, body.evidence.slice(0, Math.max(0, INBOX_EVIDENCE_MAX - before._count.evidence)), before._count.evidence);
    const added = await prisma.$transaction(async (tx) => {
      // Not when somebody sorted it a moment ago: what is added then would be lost.
      const { count } = await tx.inboxItem.updateMany({ where: { id: before.id, state: "waiting" }, data: affected.added ? { affected: affected.list, ...inboxChange(before) } : { updatedAt: new Date() } });
      if (count && evidence.length) await tx.inboxEvidence.createMany({ data: evidence.map((e) => ({ ...e, itemId: before.id })) });
      return count > 0;
    });
    if (!added) agentError(409, "Somebody just sorted this report. Send it again to see what came of it.");
    const text = saysMore(before, body) ? " The text wasn't changed. Use update_inbox_report to change it." : "";
    return { ...same, revision: String(before.revision + (affected.added ? 1 : 0)), addedAffected: affected.added, addedEvidence: evidence.length, message: `Added to your report with the same fingerprint: ${affected.added} new affected, ${evidence.length} new evidence.${text}`, audit: audit(before.id, { merged: true, affected: affected.added, evidence: evidence.length }) };
  }

  await assertRoomInInbox(agent.id);
  const place = await inboxPlace(body.system, body.hint ?? "");
  const evidence = await evidenceRows(agent, body.evidence, 0);
  const item = await prisma.inboxItem
    .create({
      data: {
        ...columns,
        ...place,
        source: isOwnKey(agent) ? "manual" : "agent",
        fingerprint,
        reporterId: agent.id,
        ...(evidence.length ? { evidence: { createMany: { data: evidence } } } : {}),
      },
      select: { id: true, state: true },
    })
    .catch((e: { code?: string }) => {
      if (e.code === "P2002") agentError(409, "You are sending the same report twice at once. Send it again to add to it.");
      throw e;
    });
  return {
    reportId: item.id,
    merged: false,
    state: item.state,
    revision: "0",
    addedAffected: columns.affected.length,
    addedEvidence: evidence.length,
    message: "In the shared inbox. A person will give it an engagement and a system, or dismiss it. Until then you can correct it with update_inbox_report.",
    audit: audit(item.id, { severity: columns.severity, evidence: evidence.length, affected: columns.affected.length }),
  };
}

/** Prisma filter: what this agent reported. For the key of a person that is what came in with it, not what they reported in the app. */
export async function reportsOf(agent: SessionUser): Promise<Prisma.InboxItemWhereInput> {
  const withIt = isOwnKey(agent) ? await prisma.activityEvent.findMany({ where: { tokenId: agent.tokenId, action: "reported_finding" }, distinct: ["entityId"], orderBy: { createdAt: "desc" }, take: 500, select: { entityId: true } }) : null;
  return { AND: [{ reporterId: agent.id }, ...(withIt ? [{ id: { in: withIt.flatMap((r) => r.entityId ?? []) } }] : [])] };
}

export async function listReportsOf(agent: SessionUser, state?: string) {
  const rows = await prisma.inboxItem.findMany({ where: { AND: [await reportsOf(agent), state ? { state } : {}] }, orderBy: { createdAt: "desc" }, take: 500, select: { ...inboxListSelect, fingerprint: true } });
  // The finding only when the agent is on its engagement.
  const outcomes = await inboxOutcomes(agent, rows.map((r) => r.findingId));
  return rows.map((r) => {
    const { id, title, severity, reason, createdAt, decidedAt, finding } = inboxListItem(r, outcomes);
    /** While it waits it can be changed, with update_inbox_report. */
    const change = { canUpdate: r.state === "waiting" && agentMay(agent, "findings"), revision: String(r.revision) };
    return { id, title, severity, state: r.state, ...change, fingerprint: r.fingerprint, reason, createdAt, decidedAt, finding: finding && { id: finding.id, ref: finding.ref, engagementId: finding.engagementId } };
  });
}
