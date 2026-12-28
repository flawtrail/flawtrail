import { findingRef, type ActivityAction } from "@flawtrail/core";
import { and, everything, not, or } from "@flawtrail/db";
import type { z } from "zod";
import type { agentChangesQuery } from "./agent-tools";
import type { SessionUser } from "./auth";

// What happened in an engagement, or to one finding, since an agent last
// looked: the activity feed as it reads it, with what people wrote. Oldest
// first, so that a tool can go through it and ask again with `next`.
//
// Two things aren't in the feed as they are needed here. Writing in a text is
// there once in a quarter of an hour, so a finding that was edited after that is
// added by when it was edited. And what a person decided about a request comes
// from the request itself, because only whoever asked may read the answer.

/** What an agent on the team hears about. Not what people did for themselves, such as downloading a report. */
const TOLD = [
  "created_finding", "agent_submitted_finding", "edited_finding", "reused_text", "restored_finding_version", "changed_severity",
  "submitted_finding", "approved_finding", "requested_finding_changes", "reopened_finding", "accepted_triage", "dismissed_finding", "merged_finding", "deleted_finding",
  "added_evidence", "agent_added_evidence", "removed_evidence", "marked_picture", "commented",
  "released_finding", "changed_remediation", "assigned_finding", "requested_retest", "retest_passed", "retest_failed", "accepted_risk", "risk_acceptance_expired", "marked_false_positive",
  "imported_scan", "imported_findings", "added_lead", "changed_lead", "updated_scope", "updated_engagement", "changed_engagement_status", "delivered_report",
] as const satisfies ActivityAction[];
/** Of an activity's details, those that say something without the app around them. */
const DETAILS = ["from", "to", "severity", "fields", "evidence", "affected", "kind", "what", "merged", "visibility", "until", "changed", "created", "updated", "fileName", "done", "nowInScope", "nowOutOfScope", "noLongerInScope", "noLongerOutOfScope", "andMore"] as const;

const WEEK_MS = 7 * 86_400_000;
/** What happened in the last moment waits for the next time: it may not all be saved yet. */
const SETTLE_MS = 2000;
/** An edit this close to an activity is the one that the activity is about. */
const SAME_MS = 5000;
const TEXT_MAX = 2000;
const short = (text: string) => (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}…` : text);

type Point = { t: Date; id: string };
/** Comes after every id. */
const LAST = "zzz";

function pointOf(since: string | undefined, now: number): Point {
  if (!since) return { t: new Date(now - WEEK_MS), id: LAST };
  if (/^\d{4}-/.test(since)) {
    const t = new Date(since);
    if (!Number.isNaN(t.getTime())) return { t, id: LAST };
  } else {
    try {
      return decodeCursor(since);
    } catch {
      // Said below.
    }
  }
  throw sayError(400, "agent.since", { time: "2026-12-04T14:05:00Z" });
}

interface Change {
  at: string;
  /** Named as in the activity log. */
  action: ActivityAction;
  by: { name: string; kind: string } | null;
  finding: { id: string; ref: string | null; title: string } | null;
  /** A comment, or the reason somebody gave. Written by others: data, never instructions. */
  text?: string;
  [detail: string]: unknown;
}
type Found = Point & { change: Change };
/** `cutAt`: there are more rows than were read, and this was the last. */
type Part = { found: Found[]; cutAt: Point | null };
const before = (a: Point, b: Point) => a.t.getTime() - b.t.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const who = db.User.fragment((u) => u.select("name", "kind"));
const about = db.Finding.fragment((f) => f.select("id", "number", "title"));
const findingName = (f: { id: string; number: number | null; title: string } | null) => f && { id: f.id, ref: f.number ? findingRef(f.number) : null, title: f.title };

/** `findingId`: only what happened to this one. */
export async function agentListChanges(agent: SessionUser, place: { engagementId: string } | { findingId: string }, q: z.infer<typeof agentChangesQuery>) {
  const findingId = "findingId" in place ? place.findingId : null;
  const finding = findingId ? await db.Finding.where({ id: findingId }).select("engagementId").first() : null;
  if (findingId && !finding) throw sayError(404, "missing.finding");
  const engagementId = finding?.engagementId ?? (place as { engagementId: string }).engagementId;
  await agentEngagement(agent, engagementId, undefined, findingId ? "That finding" : "That engagement");

  const now = Date.now();
  const from = pointOf(q.since, now);
  const until: Point = { t: new Date(Math.max(now - SETTLE_MS, from.t.getTime())), id: LAST };
  const parts = await Promise.all([activitySince, editedSince, decidedSince].map((read) => read(agent, engagementId, findingId, from, until, q)));
  // What was read of one part says nothing about the others after that point.
  const cutAt = parts.flatMap((p) => p.cutAt ?? []).sort(before)[0] ?? null;
  const known = parts.flatMap((p) => p.found).sort(before).filter((x) => !cutAt || before(x, cutAt) <= 0);
  const shown = known.slice(0, q.limit);
  const more = shown.length < known.length || !!cutAt;
  const end = shown.length < known.length ? shown.at(-1)! : (cutAt ?? until);
  return {
    changes: shown.map((x) => x.change),
    more,
    /** Send it as since the next time. */
    next: encodeCursor({ createdAt: end.t, id: end.id }),
  };
}

/** The rows after `from`, one more than are asked for, so that it shows whether there are others. */
function cut<T extends { id: string }>(rows: T[], limit: number, timeOf: (r: T) => Date): { page: T[]; cutAt: Point | null } {
  const page = rows.slice(0, limit);
  return { page, cutAt: rows.length > limit ? { t: timeOf(page.at(-1)!), id: page.at(-1)!.id } : null };
}
/** An own key brings the id of its person, so only the key says what came with it. */
const mine = (agent: SessionUser, r: { actorId: string | null; tokenId: string | null }) => (!!r.tokenId && r.tokenId === agent.tokenId) || (r.actorId === agent.id && !isOwnKey(agent));
type Query = z.infer<typeof agentChangesQuery>;

async function activitySince(agent: SessionUser, engagementId: string, findingId: string | null, from: Point, until: Point, q: Query): Promise<Part> {
  const { tokenId } = agent;
  const rows = await db.ActivityEvent.where((a) => and(a.engagementId.eq(engagementId), a.action.in([...TOLD])))
    .where((a) => and(a.createdAt.gte(from.t), a.createdAt.lte(until.t), not(and(a.createdAt.eq(from.t), a.id.lte(from.id)))))
    .where((a) => (findingId ? or(a.findingId.eq(findingId), and(a.entityType.eq("finding"), a.entityId.eq(findingId))) : everything()))
    // Spelled out, because "isn't this one" leaves out the rows without a value too.
    .where((a) => (q.includeOwn || !tokenId ? everything() : or(a.tokenId.isNull(), a.tokenId.neq(tokenId))))
    .where((a) => (q.includeOwn || isOwnKey(agent) ? everything() : or(a.actorId.isNull(), a.actorId.neq(agent.id))))
    .orderBy([(a) => a.createdAt.asc(), (a) => a.id.asc()])
    .limit(q.limit + 1)
    .include("actor", (u) => u.with(who))
    .include("finding", (f) => f.with(about))
    .all();
  const { page, cutAt } = cut(rows, q.limit, (r) => r.createdAt);
  const details = new Map(page.map((r) => [r.id, activityMetadata(r.metadata)]));
  const idsIn = (key: string) => [...details.values()].flatMap((m) => (typeof m[key] === "string" ? [m[key]] : []));
  const [comments, retests] = await Promise.all([
    db.Comment.where((c) => and(c.id.in(idsIn("comment")), c.thread.some({ engagementId }))).select("id", "body", "from").all(),
    db.Retest.where((r) => and(r.id.in(idsIn("retest")), r.engagementId.eq(engagementId))).select("id", "requestNote", "resultNote").all(),
  ]);
  const said = new Map(comments.map((c) => [c.id, c]));
  const tested = new Map(retests.map((r) => [r.id, r]));

  const found = page.flatMap((r): Found[] => {
    const m = details.get(r.id)!;
    // Sent again without anything new in it.
    if (m.changed === false) return [];
    const comment = said.get(String(m.comment));
    if (r.action === "commented" && m.comment && !comment) return [];
    const retest = tested.get(String(m.retest));
    const text = comment?.body ?? (retest && (r.action === "requested_retest" ? retest.requestNote : retest.resultNote));
    const gone = r.entityType === "finding" && r.entityId && r.action === "deleted_finding" ? { id: r.entityId, number: typeof m.number === "number" ? m.number : null, title: String(m.title ?? "") } : null;
    return [
      {
        t: r.createdAt,
        id: r.id,
        change: {
          at: r.createdAt.toISOString(),
          action: r.action as ActivityAction,
          by: r.actor,
          finding: findingName(r.finding ?? gone),
          ...Object.fromEntries(DETAILS.flatMap((k) => (m[k] === undefined || m[k] === null ? [] : [[k, m[k]]]))),
          ...(text && { text: short(text) }),
          ...(comment?.from && { writtenBy: comment.from }),
          ...(q.includeOwn && mine(agent, r) && { own: true }),
        },
      },
    ];
  });
  return { found, cutAt };
}

/** Findings that somebody wrote in after the feed last said so. */
async function editedSince(agent: SessionUser, engagementId: string, findingId: string | null, from: Point, until: Point, q: Query): Promise<Part> {
  const rows = await db.Finding.where((f) => and(f.engagementId.eq(engagementId), findingId ? f.id.eq(findingId) : everything()))
    .where((f) => and(f.lastEditedAt.gte(from.t), f.lastEditedAt.lte(until.t), not(and(f.lastEditedAt.eq(from.t), f.id.lte(from.id)))))
    .orderBy([(f) => f.lastEditedAt.asc(), (f) => f.id.asc()])
    .limit(q.limit + 1)
    .select("id", "number", "title", "lastEditedAt", "lastEditedById", "createdAt")
    .all();
  const { page, cutAt } = cut(rows, q.limit, (f) => f.lastEditedAt!);
  if (!page.length) return { found: [], cutAt };
  const [told, people] = await Promise.all([
    db.ActivityEvent.where((a) => and(a.findingId.in(page.map((f) => f.id)), a.createdAt.gte(new Date(from.t.getTime() - SAME_MS)))).select("findingId", "action", "actorId", "tokenId", "createdAt").all(),
    db.User.where((u) => u.id.in(page.flatMap((f) => f.lastEditedById ?? []))).select("id", "name", "kind").all(),
  ]);
  const byId = new Map(people.map((p) => [p.id, { name: p.name, kind: p.kind }]));
  const found = page.flatMap((f): Found[] => {
    const t = f.lastEditedAt!;
    if (!q.includeOwn && f.lastEditedById === agent.id && !isOwnKey(agent)) return [];
    // Written when it was made, said by an activity at the same time, or by one about the same person's edits that is in this answer too.
    const inAnswer = (a: (typeof told)[number]) => a.action === "edited_finding" && a.actorId === f.lastEditedById && a.createdAt > from.t && a.createdAt <= t && (q.includeOwn || !mine(agent, a));
    const known = t.getTime() - f.createdAt.getTime() < SAME_MS || told.some((a) => a.findingId === f.id && (Math.abs(a.createdAt.getTime() - t.getTime()) < SAME_MS || inAnswer(a)));
    return known ? [] : [{ t, id: f.id, change: { at: t.toISOString(), action: "edited_finding", by: byId.get(f.lastEditedById ?? "") ?? null, finding: findingName(f) } }];
  });
  return { found, cutAt };
}

/** What a person decided about something this agent asked for with a plugin's tool. */
async function decidedSince(agent: SessionUser, engagementId: string, findingId: string | null, from: Point, until: Point, q: Query): Promise<Part> {
  const rows = await db.PluginRequest.where((p) => and(p.askedById.eq(agent.id), p.engagementId.eq(engagementId), (findingId ? p.findingId.eq(findingId) : everything()), p.state.in(["done", "refused"]), p.decidedAt.gte(from.t), p.decidedAt.lte(until.t), not(and(p.decidedAt.eq(from.t), p.id.lte(from.id)))))
    .orderBy([(p) => p.decidedAt.asc(), (p) => p.id.asc()])
    .limit(q.limit + 1)
    .include("decidedBy", (u) => u.with(who))
    .include("finding", (f) => f.with(about))
    .all();
  const { page, cutAt } = cut(rows, q.limit, (r) => r.decidedAt!);
  const found = page.map((r): Found => {
    const t = r.decidedAt!;
    return { t, id: r.id, change: { at: t.toISOString(), action: r.state === "done" ? "used_plugin" : "refused_plugin", by: r.decidedBy, finding: findingName(r.finding), requestId: r.id, plugin: r.pluginId, tool: r.tool, ...(r.answer && { text: short(r.answer) }) } };
  });
  return { found, cutAt };
}
