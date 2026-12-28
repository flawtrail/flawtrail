import { createHash } from "node:crypto";
import { NARRATIVE_KEYS, severityFromScore, type DocNode, type NarrativeField } from "@flawtrail/core";
import { findingFieldsFor, addAll, and, type Change, type Db, json, type On, plus, type Row, sql, there, type Where } from "@flawtrail/db";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { z } from "zod";
import type { AgentAudit } from "./agent";
import { isBlank, textForAgent, writeForAgent } from "./agent-text";
import { AgentInputError, cleanCwe, httpUrls, mergeAffectedLists, type agentFindingUpdateSchema, type agentReportUpdateSchema } from "./agent-tools";
import type { SessionUser } from "./auth";
import { steadyJson } from "./findings";
import { sayError } from "./say";

// What an agent may change about a finding, and how it does.
//
//   Its own, while it waits in triage: everything.
//   Any other until it goes to review: what no person has written yet. That is what is
//     empty, what an import or a plugin brought and nobody touched, and what this agent
//     filled in before. It can add to what is affected, and takes nothing away.
//   With the permission "Edit the report": the same, and what others wrote.
//   In review, approved, released or dismissed: nothing.
//
// For a key or an app that writes in somebody's name, its own is what came in with it,
// while it is a draft that was never sent to review.
//
// Every change has the revision that it is about, so nobody's words are written over
// unread, and leaves a version from before it. The person who reviews sees that it was
// changed, and can't accept what they haven't read (assertSeen).

type Tx = Db;

const FACTS = ["title", "severity", "cvssVector", "cwe", "owasp", "affected", "references", "system", "fields"] as const;
export const UPDATE_FIELDS = [...FACTS, ...NARRATIVE_KEYS] as const;
export type UpdateField = (typeof UPDATE_FIELDS)[number];

const sameAs = (a: unknown, b: unknown) => steadyJson(a) === steadyJson(b);
const print = (value: unknown) => createHash("sha256").update(steadyJson(value)).digest("base64url").slice(0, 16);
type Texts = Record<NarrativeField, unknown>;
/** What `revisionOf` needs of a finding. */
export const REVISION = ["id", "title", "severity", "cvssVector", "cwe", "owasp", "affected", "references", "systemId", "fields", ...NARRATIVE_KEYS] as const;
/** An empty one is the same whether nobody wrote in it, or somebody emptied it. */
const texts = (f: Partial<Texts>) => NARRATIVE_KEYS.map((k) => (isBlank(f[k] as DocNode | null) ? null : normalizeDocument(f[k])));

/** The same for a finding as long as nobody changes what the report says about it. */
export const revisionOf = (f: Pick<Row<"Finding">, (typeof REVISION)[number]>): string => print([f.title, f.severity, f.cvssVector, f.cwe, f.owasp, f.affected, f.references, f.systemId, f.fields, ...texts(f)]);

// ---------------------------------------------------------------------------
// What it may change

export interface Standing {
  /** The names of what update_finding takes from this agent now. */
  canUpdate: UpdateField[];
  /** What nothing is said about yet. */
  empty: UpdateField[];
  /** Why it isn't everything. */
  why?: string;
}

const ONLY_EMPTY = "you can only add to affected, and fill in what is empty or what an import brought and nobody has changed since.";
const onlyEmpty = (agent: SessionUser) => (agentMay(agent, "report") ? `AI is turned off for this engagement, so here ${ONLY_EMPTY}` : `Without the permission "Edit the report" ${ONLY_EMPTY}`);

/** Whether this agent may change what others wrote for the report. The permission doesn't count where AI is turned off, except for a person's own API key, which needn't be AI. */
export async function mayEditReport(agent: SessionUser, e: Pick<Row<"Engagement">, "aiExcluded" | "label">): Promise<boolean> {
  return agentMay(agent, "report") && (agent.actsFor?.aiBlockedLabels === null || !aiTurnedOff(await orgSettings(), e));
}

/** Why no agent changes anything about it any more. */
function shut(f: Pick<Row<"Finding">, "state" | "releasedAt">): string | null {
  if (f.releasedAt) return "This finding was released to its owners and can't be changed. Write a comment instead.";
  if (f.state === "dismissed") return "This finding was dismissed, so it can't be changed. If you have new evidence, submit it again.";
  if (!UNCHECKED_STATES.includes(f.state)) return "This finding is in review or approved, so it can't be changed. Write a comment instead.";
  return null;
}

/** Which of these are this agent's own, to change as it likes. */
async function ownAmong(agent: SessionUser, rows: Pick<Row<"Finding">, "id" | "state" | "createdById">[], tx: Tx): Promise<Set<string>> {
  const person = writerOf(agent);
  if (!person) return new Set(rows.filter((f) => f.state === "triage" && f.createdById === agent.id).map((f) => f.id));
  const drafts = rows.filter((f) => f.state === "draft" && f.createdById === person.id).map((f) => f.id);
  if (!drafts.length || !agent.tokenId) return new Set();
  const [came, sent] = await Promise.all([
    tx.ActivityEvent.where((a) => and(a.findingId.in(drafts), a.tokenId.eq(agent.tokenId!), a.action.eq("created_finding"))).select("findingId").all(),
    tx.ActivityEvent.where((a) => and(a.findingId.in(drafts), a.action.in(["submitted_finding", "approved_finding"]))).select("findingId").all(),
  ]);
  const checked = new Set(sent.map((a) => a.findingId));
  return new Set(came.flatMap((a) => (a.findingId && !checked.has(a.findingId) ? [a.findingId] : [])));
}

/**
 * The texts of these findings that no person has written. Every change leaves versions, and
 * the first one is how a finding came in. So whoever a text differs with from one version to
 * the next wrote it. What was edited before there were first versions counts as a person's.
 */
async function unwritten(agent: SessionUser, rows: Pick<Row<"Finding">, "id" | "source">[], tx: Tx): Promise<Map<string, Set<NarrativeField>>> {
  const author = (writerOf(agent) ?? agent).id;
  const via = writerOf(agent) ? agent.actsFor!.app : "";
  const out = new Map(rows.map((f) => [f.id, new Set<NarrativeField>()]));
  const some = rows.map((f) => f.id);
  if (!some.length) return out;
  // Only prints of the texts leave the database: a version holds all of a finding.
  const texts = { description: "text", impact: "text", steps: "text", recommendation: "text" } as const;
  const versions = await tx.rows(sql`
    SELECT v."findingId" AS "id", v."number", v."kind", v."createdById" AS "by", v."via",
      md5(coalesce(nullif(v."snapshot"->'description', 'null')::text, '')) AS "description",
      md5(coalesce(nullif(v."snapshot"->'impact', 'null')::text, '')) AS "impact",
      md5(coalesce(nullif(v."snapshot"->'steps', 'null')::text, '')) AS "steps",
      md5(coalesce(nullif(v."snapshot"->'recommendation', 'null')::text, '')) AS "recommendation"
    FROM "FindingVersion" v
    WHERE v."findingId" = ANY(${some}) AND EXISTS (
      SELECT 1 FROM "FindingVersion" a WHERE a."findingId" = v."findingId" AND (a."kind" = 'first' OR (a."kind" = 'agent' AND a."createdById" = ${author} AND a."via" = ${via})))
    ORDER BY v."findingId", v."number"`, { id: "text", number: "int", kind: "text", by: "text?", via: "text", ...texts });
  const now = await tx.rows(sql`
    SELECT f."id", EXISTS (SELECT 1 FROM "FindingVersion" v WHERE v."findingId" = f."id") AS "versions",
      md5(coalesce(nullif(f."description", 'null')::text, '')) AS "description",
      md5(coalesce(nullif(f."impact", 'null')::text, '')) AS "impact",
      md5(coalesce(nullif(f."steps", 'null')::text, '')) AS "steps",
      md5(coalesce(nullif(f."recommendation", 'null')::text, '')) AS "recommendation"
    FROM "Finding" f WHERE f."id" = ANY(${some})`, { id: "text", versions: "bool", ...texts });
  const imported = new Set(rows.filter((f) => f.source === "import").map((f) => f.id));
  const history = new Map<string, typeof versions>();
  for (const v of versions) history.set(v.id, [...(history.get(v.id) ?? []), v]);
  for (const f of now) {
    const [first, ...later] = history.get(f.id) ?? [];
    for (const k of NARRATIVE_KEYS) {
      let theirs = first ? first.kind !== "first" || !imported.has(f.id) : f.versions || !imported.has(f.id);
      let text = first?.[k] ?? f[k];
      for (const v of later) {
        if (v[k] === text) continue;
        text = v[k];
        theirs = !(v.kind === "agent" && v.by === author && v.via === via);
      }
      if (!theirs && f[k] === text) out.get(f.id)!.add(k);
    }
  }
  return out;
}

const KNOWN = ["id", "state", "releasedAt", "createdById", "source", "cvssVector", "cwe", "owasp", "affected", "references", "systemId", "fields", ...NARRATIVE_KEYS] as const;
type Known = Pick<Row<"Finding">, (typeof KNOWN)[number]>;

function emptyIn(f: Known): UpdateField[] {
  const facts = { title: false, severity: false, cvssVector: !f.cvssVector, cwe: !f.cwe, owasp: !f.owasp, affected: !f.affected.length, references: !f.references.length, system: !f.systemId, fields: false };
  return UPDATE_FIELDS.filter((k) => (k in facts ? facts[k as keyof typeof facts] : isBlank(f[k as NarrativeField] as DocNode | null)));
}

/** What an agent may change about each of these findings of one engagement. `no`: why it can't change anything there. `report`: from mayEditReport. */
async function standings(agent: SessionUser, rows: Known[], { no, report }: { no?: string; report: boolean }, tx: Tx = db): Promise<Map<string, Standing>> {
  const open = no ? [] : rows.filter((f) => !shut(f));
  const all = report ? new Set(open.map((f) => f.id)) : await ownAmong(agent, open, tx);
  const free = await unwritten(agent, open.filter((f) => !all.has(f.id)), tx);
  return new Map(
    rows.map((f) => {
      const empty = emptyIn(f);
      const why = no ?? shut(f);
      if (why) return [f.id, { canUpdate: [], empty, why }];
      if (all.has(f.id)) return [f.id, { canUpdate: [...UPDATE_FIELDS], empty }];
      // Of the fields of the engagement each one that is empty, and to what it affects it can add.
      const canUpdate = UPDATE_FIELDS.filter((k) => k === "fields" || k === "affected" || empty.includes(k) || free.get(f.id)!.has(k as NarrativeField));
      return [f.id, { canUpdate, empty, why: onlyEmpty(agent) }];
    }),
  );
}

/** Which of the findings in a list this agent can change something about. */
export async function standingsIn(agent: SessionUser, engagementId: string, ids: string[]): Promise<Map<string, Standing>> {
  const here = await standingIn(agent, engagementId);
  const rows = await db.Finding.where((f) => and(f.id.in(ids), f.engagementId.eq(engagementId)))
    .select(...KNOWN)
    .all();
  return standings(agent, rows, here);
}

/** Whether it can write in this engagement at all, and if not, why. */
async function standingIn(agent: SessionUser, engagementId: string): Promise<{ no?: string; report: boolean }> {
  const access = await agentEngagement(agent, engagementId, undefined, "That finding");
  try {
    assertAgentMay(agent, writes(agent));
    await assertAgentCanWrite(agent, access, access.engagement);
    return { report: await mayEditReport(agent, access.engagement) };
  } catch (e) {
    return { no: (e as { statusMessage?: string }).statusMessage ?? "You can't change anything here.", report: false };
  }
}

/** Either permission will do. Which findings, and what about them, comes after. */
const writes = (agent: SessionUser) => (agentMay(agent, "findings") ? "findings" : "report");

// ---------------------------------------------------------------------------
// Changing a finding

/** Somebody else was faster. With what it says now, so that an agent can go on from there. */
export const changedSince = (what: string, now: object): never => agentError(409, `Somebody changed this ${what} since you read it, so nothing was changed. Below is what it says now. Put your change into that, and send it with its revision.`, { code: "changed", now });
const STALE = Symbol("stale");
/** What an agent can put right about what it sent, as a 400. */
export function refused(e: unknown): unknown {
  return e instanceof AgentInputError ? createError({ statusCode: 400, statusMessage: e.message.slice(0, 400) }) : e;
}

const list = (names: readonly string[]) => new Intl.ListFormat("en-GB").format(names);

export async function updateFinding(agent: SessionUser, findingId: string, { revision, ...sent }: z.infer<typeof agentFindingUpdateSchema>) {
  const { person, ...f } = await findingAtWork(agent, findingId, writes(agent));
  const asked = UPDATE_FIELDS.filter((k) => sent[k] !== undefined);
  if (!asked.length) agentError(400, "Nothing to change. Send the fields that should say something else, with the revision.");
  await throttleKey(`agent-edit:${agent.id}`, { limit: 600, windowMs: 60 * 60_000, lockMs: 60_000 });
  const engagement = there(await db.Engagement.first({ id: f.engagementId }));
  const report = await mayEditReport(agent, engagement);
  const defs = sent.fields ? (await findingFieldsFor(db, engagement)).fields : [];
  const fields = sent.fields && knownFields(defs, sent.fields);
  const system = sent.system === undefined ? undefined : sent.system ? await resolveSystem(f.engagementId, sent.system) : null;
  const cvss = cvssUpdate(sent.cvssVector?.trim());
  const author = person ?? agent;
  const via = person ? agent.actsFor!.app : "";

  let was!: Row<"Finding">;
  let changed: string[] = [];
  let left: string[] = [];
  const notes: string[] = [];
  const done = await collabRooms
    .change(`finding:${findingId}`, {
      async change(tx, now) {
        was = there(await tx.Finding.first({ id: findingId }));
        const no = shut(was);
        if (no) agentError(409, no);
        if (revisionOf({ ...was, ...now } as Row<"Finding">) !== revision) throw STALE;
        const may = (await standings(agent, [was], { report }, tx)).get(findingId)!;
        const all = !may.why;

        const data: Change<"Finding"> = {};
        const set = (name: UpdateField, next: Change<"Finding">) => {
          if (Object.entries(next).every(([k, v]) => sameAs(v, was[k as keyof Row<"Finding">]))) return;
          if (!may.canUpdate.includes(name)) return void left.push(name);
          Object.assign(data, next);
          changed.push(name);
        };
        if (sent.title !== undefined) set("title", { title: sent.title });
        if ("cvssVector" in cvss) set("cvssVector", cvss);
        // The rating follows a new vector, unless somebody gave it another one than the old vector says.
        const rated = was.cvssScore == null || severityFromScore(was.cvssScore) === was.severity;
        const follows = all && changed.includes("cvssVector") && rated && "cvssScore" in cvss && cvss.cvssScore != null ? severityFromScore(cvss.cvssScore) : null;
        if (sent.severity ?? follows) set("severity", { severity: (sent.severity ?? follows)! });
        if (sent.cwe !== undefined) set("cwe", { cwe: cleanCwe(sent.cwe) });
        if (sent.owasp !== undefined) set("owasp", { owasp: sent.owasp.trim() });
        if (sent.affected) {
          const affected = mergeAffectedLists([], sent.affected).list;
          if (all || was.affected.every((a) => affected.includes(a))) set("affected", { affected });
          else left.push("affected");
        }
        if (sent.references) set("references", { references: httpUrls(sent.references) });
        if (system !== undefined) set("system", { systemId: system });
        if (fields) {
          const had = (was.fields ?? {}) as Record<string, unknown>;
          const filled = (k: string) => had[k] !== undefined && had[k] !== null && had[k] !== "";
          const taken = Object.keys(fields).filter((k) => !all && filled(k) && had[k] !== fields[k]);
          left.push(...taken.map((k) => `fields.${k}`));
          set("fields", { fields: json(mergeFields(defs, had, Object.fromEntries(Object.entries(fields).filter(([k]) => !taken.includes(k))))) });
        }

        const wanted: Record<string, DocNode> = {};
        for (const k of NARRATIVE_KEYS) {
          const text = sent[k];
          if (text === undefined) continue;
          const { doc, putBack, gone } = writeForAgent(text ?? "", now[k]);
          if (sameAs(doc, now[k])) continue;
          if (!may.canUpdate.includes(k)) {
            left.push(k);
            continue;
          }
          wanted[k] = doc;
          changed.push(k);
          if (putBack.length) notes.push(`You didn't mention ${list(putBack)} in ${k}, so ${putBack.length === 1 ? "it is" : "they are"} still there.`);
          if (gone.length) notes.push(`${list(gone)} went with the sentence in ${k}.`);
        }
        if (!changed.length) return {};
        await keepFirst(tx, findingId);
        await createFindingVersion(findingId, "auto", was.lastEditedById, tx);
        if (data.systemId) await addAll(tx, "EngagementSystem", [{ engagementId: was.engagementId, systemId: data.systemId as string }], { skip: true });
        there(await tx.Finding.where({ id: findingId }).updateFirst({ ...data, lastEditedAt: new Date(), lastEditedById: author.id }));
        return wanted;
      },
      async done(tx) {
        if (changed.length) await createFindingVersion(findingId, "agent", author.id, tx, via);
        return tx.Finding.first({ id: findingId }).then(there);
      },
    })
    .catch(async (e) => {
      if (e === STALE) changedSince("finding", await agentReadFinding(agent, findingId));
      throw refused(e);
    });
  if (!done) return agentError(404, "That finding doesn't exist or was deleted.");

  const now = done.result;
  if (left.length && !changed.length) agentError(403, `Nothing was changed: ${list(left)} ${left.length === 1 ? "has" : "have"} something in ${left.length === 1 ? "it" : "them"} already. ${onlyEmpty(agent)} Write a comment with what should be different.`);
  if (left.length) notes.push(`Left as they were: ${list(left)}. ${onlyEmpty(agent)}`);
  const severity = changed.includes("severity") ? { from: was.severity, to: now.severity } : null;
  return {
    findingId,
    engagementId: now.engagementId,
    state: now.state,
    severity: now.severity,
    revision: revisionOf(now),
    changed,
    left,
    message: [changed.length ? "Changed. The text from before is kept as a version, and people see what you changed." : "It already says that, so nothing was changed.", ...notes].join(" "),
    audit: (changed.length
      ? {
          ...(person && { actor: person }),
          action: severity ? "changed_severity" : "edited_finding",
          entityType: "finding",
          entityId: findingId,
          engagementId: now.engagementId,
          findingId,
          systemId: now.systemId,
          metadata: { number: now.number, title: now.title, fields: changed, ...severity },
        }
      : null) as AgentAudit | null,
  };
}

/** Adds to what a finding affects, as a change that people see like any other. The row has to be locked. */
export async function versionsAround<T>(tx: Tx, findingId: string, author: SessionUser, via: string, work: () => Promise<T>): Promise<T> {
  const { lastEditedById } = there(await tx.Finding.where({ id: findingId }).select("lastEditedById").first());
  await keepFirst(tx, findingId);
  await createFindingVersion(findingId, "auto", lastEditedById, tx);
  const result = await work();
  await createFindingVersion(findingId, "agent", author.id, tx, via);
  return result;
}

// ---------------------------------------------------------------------------
// What the person who reviews has seen

export interface AgentChange {
  /** Its number in the version history. */
  version: number;
  /** The version from before it, and before the ones that agents made just ahead of it. */
  since: number;
  by: string;
  /** The app or API key, when it was done in somebody's name. */
  via: string;
  at: string;
}

/** The last change by an agent, app or key to each of these findings, for the people who work on them. Released ones have none to look at. */
export async function agentChanges(of: Where<"Finding">): Promise<Map<string, AgentChange>> {
  const versions = await db.FindingVersion.where((f) => f.finding.some((fi) => and(of(fi), and(fi.releasedAt.isNull(), fi.versions.some({ kind: "agent" })))))
    .orderBy((f) => f.number.desc())
    .select("findingId", "number", "kind", "createdAt", "createdById", "via")
    .all();
  const names = await namesOf(versions.map((v) => (v.kind === "agent" ? v.createdById : null)));
  const out = new Map<string, AgentChange>();
  for (const v of versions) {
    const known = out.get(v.findingId);
    if (!known) {
      if (v.kind === "agent") out.set(v.findingId, { version: v.number, since: 0, by: names.get(v.createdById ?? "") ?? "", via: v.via, at: v.createdAt.toISOString() });
    } else if (!known.since && v.kind !== "agent") known.since = v.number;
  }
  return out;
}

/** What a page sends with a decision: the last change by an agent that was on it. */
export const seenVersion = z.number().int().min(0).default(0);

/**
 * Nobody decides about a text they haven't read. `seen` is the last change by an agent that
 * was on their screen. The row has to be locked. The answer says which version they did see.
 */
export async function assertSeen(tx: Tx, findingId: string, seen: number): Promise<void> {
  const missed = await tx.FindingVersion.where((f) => and(f.findingId.eq(findingId), f.kind.eq("agent"), f.number.gt(seen))).orderBy((f) => f.number.asc()).select("number").first();
  if (missed) throw sayError(409, "changed.finding", undefined, { code: "changed", since: missed.number - 1 });
}

// ---------------------------------------------------------------------------
// Reports in the shared inbox

/** What the report says, as whoever sorts it compares it. */
const snapshotOf = (i: Row<"InboxItem">) => ({ title: i.title, severity: i.severity, cvssVector: i.cvssVector, cwe: i.cwe, owasp: i.owasp, affected: i.affected, references: i.references, hint: i.hint, systemId: i.systemId, ...Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, i[k]])) });

/** With a change to a report: it counts, and how it was first sent is kept. */
export const inboxChange = (before: Row<"InboxItem">, now: On<"InboxItem">) => ({ revision: plus(now.revision, 1), changedAt: new Date(), ...(before.original ? {} : { original: json(snapshotOf(before)) }) });

export async function updateInboxReport(agent: SessionUser, reportId: string, { revision, ...sent }: z.infer<typeof agentReportUpdateSchema>) {
  assertAgentMay(agent, "findings");
  const item = await db.InboxItem.where(await reportsOf(agent)).where({ id: reportId }).first();
  if (!item) return agentError(404, "That report doesn't exist.");
  if (item.state === "dismissed") return agentError(409, `This report was dismissed, so it can't be changed${item.reason ? `: ${item.reason}` : "."}`.slice(0, 400));
  if (item.state === "accepted") {
    const finding = (await inboxOutcomes(agent, [item.findingId])).get(item.findingId ?? "");
    return agentError(409, `This report was accepted and is a finding now. ${finding ? `Use update_finding with the findingId ${finding.id}.` : "You don't have access to its engagement, so you can't change it there."}`);
  }
  await throttleKey(`agent-edit:${agent.id}`, { limit: 600, windowMs: 60 * 60_000, lockMs: 60_000 });
  const present = () => ({ reportId, revision: String(item.revision), title: item.title, severity: item.severity, ...Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, textForAgent(item[k] as DocNode | null).markdown])), affected: item.affected });
  if (String(item.revision) !== revision) changedSince("report", present());

  const cvss = cvssUpdate(sent.cvssVector?.trim());
  const rated = item.cvssScore == null || severityFromScore(item.cvssScore) === item.severity;
  const severity = sent.severity ?? (rated && "cvssScore" in cvss && cvss.cvssScore != null ? severityFromScore(cvss.cvssScore) : undefined) ?? undefined;
  // A system nobody knew by that name is the first line of the hint (inboxPlace).
  const guess = /^System: .*(?:\n|$)/;
  const hint = sent.hint ?? item.hint.replace(guess, "");
  const place = sent.system !== undefined ? await inboxPlace(sent.system, hint) : sent.hint !== undefined ? { hint: `${guess.exec(item.hint)?.[0].trimEnd().concat("\n") ?? ""}${hint}`.trim() } : {};
  const written = (k: NarrativeField) => {
    try {
      return writeForAgent(sent[k] ?? "", item[k] as DocNode | null).doc;
    } catch (e) {
      throw refused(e);
    }
  };
  const next = {
    ...(sent.title !== undefined && { title: sent.title }),
    ...cvss,
    ...(severity && { severity }),
    ...(sent.cwe !== undefined && { cwe: cleanCwe(sent.cwe) }),
    ...(sent.owasp !== undefined && { owasp: sent.owasp.trim() }),
    ...(sent.affected && { affected: mergeAffectedLists([], sent.affected).list }),
    ...(sent.references && { references: httpUrls(sent.references) }),
    ...place,
    ...Object.fromEntries(NARRATIVE_KEYS.filter((k) => sent[k] !== undefined).map((k) => [k, written(k)])),
  };
  const had = { ...item, ...Object.fromEntries(NARRATIVE_KEYS.map((k) => [k, normalizeDocument(item[k])])) };
  const changed = Object.entries(next).filter(([k, v]) => !sameAs(v, had[k as keyof Row<"InboxItem">]));
  if (!Object.keys(sent).length) agentError(400, "Nothing to change. Send the fields that should say something else, with the revision.");
  // Not whether a system by that name exists: what it sent about the place, as one thing.
  const moved = changed.some(([k]) => k === "systemId" || k === "hint");
  const names = [...changed.map(([k]) => k).filter((k) => !["cvssScore", "systemId", "hint"].includes(k)), ...(moved ? (["system", "hint"] as const).filter((k) => sent[k] !== undefined) : [])];
  if (names.length) {
    // Not when somebody sorted it a moment ago, or another run of this agent changed it.
    const count = await db.InboxItem.where({ id: item.id, state: "waiting", revision: item.revision }).updateAndCount((i) => ({ ...(Object.fromEntries(changed) as Partial<Row<"InboxItem">>), ...inboxChange(item, i) }));
    if (!count) agentError(409, "Somebody just triaged or changed this report, so nothing was changed. Check list_my_reports, then try again.");
  }
  return {
    reportId,
    state: item.state,
    revision: String(item.revision + (names.length ? 1 : 0)),
    changed: names,
    message: names.length ? "Changed. Whoever triages the inbox sees what you changed." : "It already says that, so nothing was changed.",
    audit: (names.length ? { action: "edited_inbox_report", entityType: "inbox", entityId: item.id, metadata: { title: String(next.title ?? item.title), fields: names } } : null) as AgentAudit | null,
  };
}
