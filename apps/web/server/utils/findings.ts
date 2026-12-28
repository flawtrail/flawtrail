import {
  NARRATIVE_KEYS,
  STATE_TRANSITIONS,
  cweName,
  docPlainText,
  dueDate,
  findingTodos,
  fingerprint,
  findingRef,
  isOverdue,
  owaspName,
  scoreCvss,
  type DocNode,
  type FindingState,
  type NarrativeField,
  type Severity,
} from "@flawtrail/core";
import { parseSla, todoWordsNow, addAll, always, and, type CollectionRowOf, type Db, each, json, type New, plus, type Row, there, type Where } from "@flawtrail/db";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { z } from "zod";
import type { FindingAccess } from "./access";
import { FILE_FACTS } from "./evidence";
import { fixersPer, fixersSelect, ownersSelect } from "./parties";
import { webLink } from "./validate";

// Findings: numbering, snapshots, release and the shapes the API returns.
// Two shapes: the team's (everything) and the owners' (what was released —
// no QA state, no internal evidence or threads, no source details).

type Tx = Db;

/** Next per-engagement number, atomically. Numbers are never reused. */
export async function allocateFindingNumber(tx: Tx, engagementId: string): Promise<number> {
  const e = there(await tx.Engagement.where({ id: engagementId }).select("findingSeq").updateFirst((e) => ({ findingSeq: plus(e.findingSeq, 1) })));
  return e.findingSeq - 1;
}

/** Takes a finding out of triage: it becomes a draft with a number, for whoever accepted it to write up. null when somebody else was faster, or when an agent changed it and a person has to read that first. */
export const acceptFinding = (f: Pick<Row<"Finding">, "id" | "engagementId" | "number" | "assigneeId">, byId: string | null): Promise<number | null> =>
  db.transaction(async (tx) => {
    const count = await tx.Finding.where((fi) => and(fi.id.eq(f.id), fi.state.eq("triage"), fi.releasedAt.isNull(), fi.versions.none({ kind: "agent" }))).updateAndCount({ state: "draft", ...(byId && !f.assigneeId ? { assigneeId: byId } : {}) });
    if (!count) return null;
    const number = f.number ?? (await allocateFindingNumber(tx, f.engagementId));
    there(await tx.Finding.where({ id: f.id }).updateFirst({ number }));
    return number;
  });

/** What is kept beside a narrative, so that the search and the lists don't have to read it. `words`: from todoWordsNow. */
export function narrativeFacts(f: Partial<Record<NarrativeField, unknown>>, words: string[]): { plainText: string; todos: number } {
  const plainText = NARRATIVE_KEYS.map((k) => docPlainText((f[k] ?? null) as DocNode | null))
    .filter(Boolean)
    .join("\n")
    .slice(0, 200_000);
  return { plainText, todos: findingTodos(f, words).length };
}

const SNAPSHOT_FIELDS = ["title", "severity", "cvssVector", "cvssScore", "cwe", "owasp", "affected", "references", "systemId", "fields", ...NARRATIVE_KEYS] as const;

/** The same text for the same value, in whatever order the database gives its keys. */
export const steadyJson = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

type VersionKind = "first" | "auto" | "manual" | "agent" | "review" | "release" | "restore";

/** `via`: the app or API key that did it in this person's name. */
export async function createFindingVersion(findingId: string, kind: VersionKind, userId: string | null, tx: Tx = db, via = "") {
  const f = there(await tx.Finding.first({ id: findingId }));
  const snapshot = Object.fromEntries(SNAPSHOT_FIELDS.map((k) => [k, f[k]]));
  const last = await tx.FindingVersion.where({ findingId }).orderBy((f) => f.number.desc()).select("number", "snapshot").first();
  if (last && kind === "auto" && steadyJson(last.snapshot) === steadyJson(snapshot)) return null;
  return tx.FindingVersion.create({ findingId, number: (last?.number ?? 0) + 1, kind, snapshot: json(snapshot), createdById: userId, via: via.slice(0, 120) });
}

/** Before a finding is changed for the first time: how it came in. What agents and scans bring has no version until then. */
export async function keepFirst(tx: Tx, findingId: string): Promise<void> {
  if (!(await tx.FindingVersion.where({ findingId }).select("id").first())) await createFindingVersion(findingId, "first", null, tx);
}

type Narrative = Record<NarrativeField, unknown>;

export interface NewFinding extends Pick<New<"Finding">, "title" | "severity" | "cvssVector" | "cvssScore" | "cwe" | "owasp" | "systemId" | "templateId" | "sourceDetail" | "fields"> {
  engagementId: string;
  /** Whose finding it is. */
  userId: string;
  /** Who writes it up, when that is somebody else. */
  assigneeId?: string | null;
  source: "manual" | "ai" | "template" | "import" | "agent";
  /** Given by an agent, so that the next time it sees the same thing it finds this one. */
  fingerprint?: string | null;
  affected: string[];
  references: string[];
  tags: string[];
  /** From cleanNarrative. */
  narrative: Narrative;
  evidence: Omit<New<"Evidence">, "order" | "createdById" | "findingId">[];
}

/** A write-up as the editor keeps it. Refuses what isn't a document. */
export function cleanNarrative(from: Partial<Narrative>): Narrative {
  try {
    return Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, from[k] ? normalizeDocument(from[k] as DocNode) : null])) as Narrative;
  } catch {
    throw createError({ statusCode: 400, statusMessage: "The text couldn't be saved, because its format isn't valid." });
  }
}

/** A finding somebody wrote, as a draft of theirs with the next number. */
export async function createFinding(tx: Tx, { engagementId, userId, assigneeId = userId, fingerprint: given, narrative, evidence, ...rest }: NewFinding) {
  const docs = Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, json(narrative[k] ?? undefined)]));
  const created = await tx.Finding.create({
    ...rest,
    ...docs,
    engagementId,
    number: await allocateFindingNumber(tx, engagementId),
    ...narrativeFacts(narrative, await todoWordsNow(tx)),
    state: "draft",
    fingerprint: given || fingerprint(["manual", rest.title, rest.systemId ?? ""]),
    createdById: userId,
    assigneeId,
    lastEditedById: userId,
    evidence: each(evidence.map((e, i) => ({ ...e, assetId: e.assetId ?? null, order: i + 1, createdById: userId }))),
  });
  if (rest.systemId) await addAll(tx, "EngagementSystem", [{ engagementId, systemId: rest.systemId }], { skip: true });
  await createFindingVersion(created.id, "manual", userId, tx);
  return created;
}

/** Two lists as one, without repeats. */
export const unionOf = (x: string[], y: string[], max: number) => [...new Set([...x, ...y])].slice(0, max);

/** Release findings to their system owners: remediation starts, the SLA clock starts. */
export async function releaseFindings(tx: Tx, ids: string[], userId: string, at = new Date()) {
  const org = await tx.OrgSettings.first({ id: "org" });
  const sla = parseSla(org?.slaDays);
  const rows = await tx.Finding.where((f) => and(f.id.in(ids), f.releasedAt.isNull(), f.state.eq("ready"))).all();
  const released: typeof rows = [];
  for (const f of rows) {
    // Not one that somebody just took back.
    const count = await tx.Finding.where({ id: f.id, releasedAt: null, state: "ready" }).updateAndCount({ releasedAt: at, releasedById: userId, status: "open", statusChangedAt: at, dueAt: dueDate(f.severity as Severity, at, sla) });
    if (!count) continue;
    await createFindingVersion(f.id, "release", userId, tx);
    released.push(f);
  }
  return released;
}

/** A released finding keeps its clock, measured from the release: with another severity comes another deadline. */
export async function deadlineAfter(f: { severity: string; releasedAt: Date | null }, severity: string | undefined): Promise<{ dueAt?: Date | null }> {
  if (!severity || severity === f.severity || !f.releasedAt) return {};
  return { dueAt: dueDate(severity as Severity, f.releasedAt, parseSla((await orgSettings()).slaDays)) };
}

/** Where an agent or a scan may still add to a finding: nobody has checked it, or it went back to be worked on. */
export const UNCHECKED_STATES: string[] = ["triage", "draft", "changes_requested"] satisfies FindingState[];
/** Prisma filter: only as long as it is one of those. Somebody may have sent it to review a moment ago. */
export const UNCHECKED: Where<"Finding"> = (f) => and(f.releasedAt.isNull(), f.state.in(UNCHECKED_STATES));

// ---------------------------------------------------------------------------
// Input

const docSchema = z.object({ type: z.literal("doc") }).passthrough().nullable();
const text = (max: number) => z.string().trim().max(max);

export const findingPatchSchema = z
  .object({
    title: text(300).min(1),
    severity: z.enum(["critical", "high", "medium", "low", "info"]),
    cvssVector: text(200),
    cwe: z.string().trim().regex(/^(CWE-)?\d{0,6}$/i, "Use a CWE number like 639").transform((v) => v.replace(/^CWE-/i, "")),
    owasp: text(20),
    affected: z.array(text(500).min(1)).max(500),
    references: z.array(webLink).max(50),
    tags: z.array(text(40).min(1)).max(30),
    systemId: z.string().max(64).nullable(),
    assigneeId: z.string().max(64).nullable(),
    fields: z.record(z.string(), z.unknown()),
  })
  .partial();
export type FindingPatch = z.infer<typeof findingPatchSchema>;

/** Validate a CVSS vector and derive the score; "" clears it. */
export function cvssUpdate(vector: string | undefined): { cvssVector: string; cvssScore: number | null } | Record<string, never> {
  if (vector === undefined) return {};
  if (!vector) return { cvssVector: "", cvssScore: null };
  const r = scoreCvss(vector);
  if (!r) throw createError({ statusCode: 400, statusMessage: "That CVSS vector isn't complete or valid. Use a CVSS 3.1 or 4.0 base vector." });
  return { cvssVector: r.vector, cvssScore: r.score };
}

export const narrativeSchema = z.object(Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, docSchema.optional()])) as Record<(typeof NARRATIVE_KEYS)[number], z.ZodOptional<typeof docSchema>>);

// ---------------------------------------------------------------------------
// Output

export const findingInclude = db.Finding.fragment((f) =>
  f
    .with(fixersSelect)
    .include("engagement", (e) => always(e.select("id", "code", "title", "status", "label", "language", "aiExcluded", "pluginsExcluded", "customerId")))
    .include("system", (s) => s.with(ownersSelect).select("id", "key", "name", "criticality"))
    .include("assignee", (u) => u.select("id", "name"))
    .include("createdBy", (u) => u.select("id", "name", "kind"))
    .include("duplicateOf", (d) => d.select("id", "number", "title"))
    .include("evidence", (e) => e.orderBy([(x) => x.order.asc(), (x) => x.createdAt.asc()]).include("asset", (a) => a.select(...FILE_FACTS)))
    .include("retests", (r) => r.orderBy((x) => x.requestedAt.desc()).include("requestedBy", (u) => u.select("id", "name")).include("tester", (u) => u.select("id", "name"))),
);

export type FindingWithRelations = CollectionRowOf<ReturnType<typeof findingInclude>>;

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function cvssOf(f: { cvssVector: string; cvssScore: number | null }) {
  return f.cvssVector && f.cvssScore != null ? { vector: f.cvssVector, score: f.cvssScore, version: f.cvssVector.startsWith("CVSS:4.0/") ? "4.0" : "3.1" } : null;
}

export function serializeFinding(f: FindingWithRelations, access: Pick<FindingAccess, "view" | "canEdit" | "canReview" | "canRemediate" | "canAcceptRisk" | "canRetest" | "canSeeInternal" | "canComment">, agents = new Map<string, string>()) {
  const full = access.view === "full";
  const number = f.number;
  const base = {
    id: f.id,
    number,
    ref: number ? findingRef(number) : null,
    fullRef: number ? findingRef(number, f.engagement.code) : null,
    engagement: { id: f.engagement.id, code: f.engagement.code, title: f.engagement.title, status: f.engagement.status, label: f.engagement.label, language: f.engagement.language, customerId: full ? f.engagement.customerId : null },
    system: f.system && { id: f.system.id, key: f.system.key, name: f.system.name, criticality: f.system.criticality, owners: ownerList(f.system) },
    title: f.title,
    severity: f.severity,
    cvss: cvssOf(f),
    cwe: f.cwe,
    cweName: cweName(f.cwe),
    owasp: f.owasp,
    owaspName: owaspName(f.owasp),
    affected: f.affected,
    references: f.references,
    tags: f.tags,
    fields: f.fields,
    description: f.description,
    impact: f.impact,
    steps: f.steps,
    recommendation: f.recommendation,
    releasedAt: iso(f.releasedAt),
    status: f.status,
    dueAt: iso(f.dueAt),
    overdue: isOverdue({ status: f.status ?? "", dueAt: f.dueAt }),
    fixers: fixerList(f),
    ticket: f.ticket,
    riskReason: f.riskReason,
    riskUntil: iso(f.riskUntil),
    resolvedAt: iso(f.resolvedAt),
    statusChangedAt: iso(f.statusChangedAt),
    lastEditedAt: iso(f.lastEditedAt),
    createdAt: iso(f.createdAt),
    evidence: f.evidence
      .filter((e) => full || !e.internal)
      .map((e) => ({ id: e.id, kind: e.kind, caption: e.caption, assetId: e.assetId, width: e.asset?.width ?? null, height: e.asset?.height ?? null, file: fileOf(e.asset), request: e.request, response: e.response, body: e.body, internal: e.internal, /** An agent that added it to a finding of somebody else. */ from: (full && e.createdById !== f.createdById && agents.get(e.createdById ?? "")) || null, retestId: e.retestId, order: e.order, createdAt: iso(e.createdAt) })),
    retests: f.retests.map((r) => ({
      id: r.id,
      result: r.result,
      requestNote: r.requestNote,
      requestedAt: iso(r.requestedAt),
      requestedBy: r.requestedBy,
      resultNote: r.resultNote,
      tester: r.tester,
      performedAt: iso(r.performedAt),
    })),
    access: {
      view: access.view,
      canEdit: access.canEdit,
      canReview: access.canReview,
      canRemediate: access.canRemediate,
      canAcceptRisk: access.canAcceptRisk,
      canRetest: access.canRetest,
      canSeeInternal: access.canSeeInternal,
      canComment: access.canComment,
      transitions: full ? transitionsFor(f.state as FindingState, access) : [],
    },
  };
  if (!full) return { ...base, state: null, source: null, sourceDetail: "", assignee: null, createdBy: null, duplicateOf: null, templateId: null };
  return {
    ...base,
    state: f.state,
    source: f.source,
    sourceDetail: f.sourceDetail,
    assignee: f.assignee,
    createdBy: f.createdBy,
    duplicateOf: f.duplicateOf ? { id: f.duplicateOf.id, ref: f.duplicateOf.number ? findingRef(f.duplicateOf.number) : null, title: f.duplicateOf.title } : null,
    templateId: f.templateId,
  };
}

export function transitionsFor(state: FindingState, access: { canEdit: boolean; canReview: boolean }) {
  return (STATE_TRANSITIONS[state] ?? []).filter((t) => (t.needs === "review" ? access.canReview : access.canEdit)).map((t) => ({ to: t.to, label: t.label }));
}

/** What lists show of a finding (engagement findings, cross-engagement lists, owner views). withNames() adds the rest. */
export const findingListSelect = db.Finding.fragment((f) =>
  f
    .select("id", "number", "title", "severity", "cvssScore", "state", "status", "source", "sourceDetail", "releasedAt", "dueAt", "riskUntil", "updatedAt", "createdAt", "duplicateOfId", "todos", "ticket", "affected", "engagementId", "systemId", "assigneeId", "createdById")
    .include("evidence", (e) => e.select("internal")),
);

/** With the engagement, the system and the people of each finding. The same few are in most rows of a list, so each of them is read once. */
export async function withNames(rows: CollectionRowOf<ReturnType<typeof findingListSelect>>[]) {
  const ids = rows.map((f) => f.id);
  const named = (...keys: ("engagementId" | "systemId" | "assigneeId" | "createdById")[]) => [...new Set(rows.flatMap((f) => keys.map((k) => f[k])).filter((id) => id !== null))];
  const [engagements, systems, people, fixers, retests] = await Promise.all([
    db.Engagement.where((e) => e.id.in(named("engagementId"))).select("id", "code", "title").all(),
    db.System.where((s) => s.id.in(named("systemId"))).select("id", "key", "name").all(),
    db.User.where((u) => u.id.in(named("assigneeId", "createdById"))).select("id", "name", "kind").all(),
    fixersPer(ids),
    db.Retest.where((r) => and(r.findingId.in(ids), r.result.eq("pending")))
      .orderBy((r) => r.requestedAt.asc())
      .select("findingId", "requestNote", "requestedAt")
      .include("requestedBy", (u) => u.select("id", "name"))
      .all(),
  ]);
  const engagement = new Map(engagements.map((e) => [e.id, e]));
  const system = new Map(systems.map((s) => [s.id, s]));
  const person = new Map(people.map((u) => [u.id, u]));
  // The last one that was asked for, when there are more.
  const retest = new Map(retests.map((r) => [r.findingId, r]));
  return rows.flatMap((f) => {
    const its = engagement.get(f.engagementId);
    // Deleted with its engagement a moment ago.
    if (!its) return [];
    return {
      ...f,
      engagement: its,
      system: system.get(f.systemId!) ?? null,
      assignee: person.get(f.assigneeId!) ?? null,
      createdBy: person.get(f.createdById!) ?? null,
      fixers: fixers.get(f.id)!,
      retest: retest.get(f.id) ?? null,
    };
  });
}
export type FindingListRow = Awaited<ReturnType<typeof withNames>>[number];

export function findingListItem(f: FindingListRow, view: "full" | "released") {
  const full = view === "full";
  return {
    id: f.id,
    number: f.number,
    ref: f.number ? findingRef(f.number) : null,
    fullRef: f.number ? findingRef(f.number, f.engagement.code) : null,
    title: f.title,
    severity: f.severity,
    cvssScore: f.cvssScore,
    state: full ? f.state : null,
    status: f.status,
    source: full ? f.source : null,
    sourceDetail: full ? f.sourceDetail : "",
    releasedAt: iso(f.releasedAt),
    dueAt: iso(f.dueAt),
    overdue: isOverdue({ status: f.status ?? "", dueAt: f.dueAt }),
    riskUntil: iso(f.riskUntil),
    ticket: f.ticket,
    updatedAt: iso(f.updatedAt),
    createdAt: iso(f.createdAt),
    duplicateOfId: full ? f.duplicateOfId : null,
    /** How many TODOs are in its text. For the team: its owners read what was released as it is. */
    todos: full ? (f.todos ?? 0) : null,
    engagement: f.engagement,
    system: f.system,
    assignee: full && f.assignee ? { id: f.assignee.id, name: f.assignee.name } : null,
    fixers: f.fixers,
    createdBy: full ? f.createdBy : null,
    evidenceCount: f.evidence.filter((e) => full || !e.internal).length,
    affectedCount: f.affected.length,
    /** The owner's open retest request, if one is waiting. */
    retestRequest: f.retest && { note: f.retest.requestNote, requestedAt: f.retest.requestedAt.toISOString(), requestedBy: f.retest.requestedBy },
  };
}

/** What a retest result does to the finding. */
export function retestOutcome(result: "passed" | "failed", at: Date) {
  return result === "passed"
    ? { status: "resolved", resolvedAt: at, statusChangedAt: at, riskReason: "", riskUntil: null, riskAcceptedById: null }
    : { status: "open", resolvedAt: null, statusChangedAt: at };
}
