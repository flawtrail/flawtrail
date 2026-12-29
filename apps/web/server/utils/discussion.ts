import type { H3Event } from "h3";
import { always, type CollectionRowOf, type Db, each, sql, there } from "@flawtrail/db";
import type { EngagementAccess, FindingAccess } from "./access";
import type { SessionUser } from "./auth";

// Comment threads live on a finding (internal or shared with the owners and fixers) or
// on the report (a section; always internal).

export const threadInclude = db.CommentThread.fragment((t) =>
  t
    .include("createdBy", (u) => always(u.select("id", "name", "kind")))
    .include("comments", (c) => c.orderBy((x) => x.createdAt.asc()).include("author", (u) => always(u.select("id", "name", "kind")))),
);
type ThreadWithComments = CollectionRowOf<ReturnType<typeof threadInclude>>;

/** Who can resolve a thread that somebody else started: on a finding, and in a report. */
export const resolvesOnFinding = (a: FindingAccess) => a.canEdit || a.canReview || a.engagement.canManage || a.canRemediate;
export const resolvesInReport = (a: EngagementAccess) => a.canWrite || a.canManage;

/** The threads as their reader may see them. Pass every one of them that this person can read. */
export function threadRows(threads: ThreadWithComments[], me: string, { internal, resolves }: { internal: boolean; resolves: boolean }) {
  const read = new Set(threads.flatMap((t) => t.comments.map((c) => c.id)));
  return threads.map((t) => ({
    id: t.id,
    findingId: t.findingId,
    field: t.field,
    quote: t.quote,
    visibility: t.visibility,
    resolved: t.resolved,
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
    canResolve: resolves || t.createdBy.id === me,
    createdAt: t.createdAt.toISOString(),
    createdBy: t.createdBy,
    /** A plugin brought it here. What is answered in Flawtrail stays there. */
    outside: !!t.outsideKey,
    comments: t.comments.map((c) => ({
      id: c.id,
      body: c.body,
      author: c.author,
      from: c.from,
      answersId: c.answersId && read.has(c.answersId) ? c.answersId : null,
      /** That there is one, and nothing else about it. */
      answersInternal: !!c.answersId && !read.has(c.answersId),
      // For the owners it was said when it was shared: above what they have read already, they would miss it.
      createdAt: (internal ? c.createdAt : (c.sharedAt ?? c.createdAt)).toISOString(),
      editedAt: c.editedAt && (internal || !c.sharedAt || c.editedAt > c.sharedAt) ? c.editedAt.toISOString() : null,
      sharedAt: internal ? (c.sharedAt?.toISOString() ?? null) : null,
      mine: c.author.id === me,
    })),
  }));
}

export interface ThreadAccess {
  user: SessionUser;
  thread: { id: string; engagementId: string; findingId: string | null; visibility: string; createdById: string; resolved: boolean };
  finding: { id: string; number: number | null; title: string; systemId: string | null; releasedAt: Date | null } | null;
  canComment: boolean;
  canResolve: boolean;
}

/** Everything that comes through here changes something, so it is refused as soon as the engagement is being locked away. */
export async function requireThread(event: H3Event, id: string, what = "That thread"): Promise<ThreadAccess> {
  const user = await requireUser(event);
  const t = await db.CommentThread.first({ id });
  if (!t) notFound(what);
  if (t.findingId) {
    const f = there(await db.Finding.first({ id: t.findingId }));
    const a = await findingAccessFor(user, f);
    if (!a || (t.visibility === "internal" && !a.canSeeInternal)) notFound(what);
    const { lock } = a.engagement.engagement;
    if (lock) deny(lockWords(lock)!);
    return { user, thread: t, finding: f, canComment: a.canComment, canResolve: resolvesOnFinding(a) || t.createdById === user.id };
  }
  const e = there(await db.Engagement.first({ id: t.engagementId }));
  const a = await engagementAccessFor(user, e);
  if (!a || a.view !== "full") notFound(what);
  if (e.lock) deny(lockWords(e.lock)!);
  return { user, thread: t, finding: null, canComment: can(user, "comments.write"), canResolve: resolvesInReport(a) || t.createdById === user.id };
}

/**
 * Lets the owners read an internal comment. It moves to a conversation of its own, because an internal one
 * never becomes anything else: everything around it stays with the team. Null when it isn't there any more.
 */
export function shareComment({ id, threadId }: { id: string; threadId: string }): Promise<string | null> {
  return db.transaction(async (tx) => {
    // Whoever is answering in it right now is either in the list below, or waits until this is done.
    await tx.run(sql`SELECT 1 FROM "CommentThread" WHERE id = ${threadId} FOR UPDATE`);
    const from = await tx.CommentThread.where({ id: threadId }).include("comments", (c) => c.orderBy((co) => co.createdAt.asc()).select("id", "authorId", "answersId")).first();
    const at = from?.comments.findIndex((c) => c.id === id) ?? -1;
    if (!from || at < 0) return null;
    const comment = from.comments[at]!;
    const before = from.comments[at - 1];
    const after = from.comments[at + 1];
    const to = await tx.CommentThread.create({ engagementId: from.engagementId, findingId: from.findingId, visibility: "shared", createdById: comment.authorId, ...(!before && { field: from.field, quote: from.quote }) });
    there(await tx.Comment.where({ id }).updateFirst({ threadId: to.id, sharedAt: new Date(), answersId: comment.answersId ?? before?.id ?? null }));
    if (after && !after.answersId) there(await tx.Comment.where({ id: after.id }).updateFirst({ answersId: id }));
    if (!before && !after) there(await tx.CommentThread.where({ id: from.id }).deleteFirst());
    // What is left was begun by whoever answered first. A plugin finds its own by who began it.
    else if (!before) there(await tx.CommentThread.where({ id: from.id }).updateFirst({ field: "", quote: "", ...(!from.outsideKey && { createdById: after!.authorId }) }));
    return to.id;
  });
}

/** A note that goes with a remediation step, as a shared comment both sides see. Its id goes in the activity. */
export async function remediationNote(tx: Db, f: { id: string; engagementId: string }, userId: string, body: string | undefined) {
  if (!body?.trim()) return undefined;
  const t = await tx.CommentThread.select("id")
    .include("comments", (c) => c.select("id"))
    .create({ engagementId: f.engagementId, findingId: f.id, visibility: "shared", createdById: userId, comments: each([{ authorId: userId, body: body.trim() }]) });
  return t.comments[0]!.id;
}
