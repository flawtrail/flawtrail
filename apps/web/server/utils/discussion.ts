import type { H3Event } from "h3";
import type { Prisma } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// Comment threads live on a finding (internal or shared with the owners) or
// on the report (a section; always internal).

type ThreadWithComments = Prisma.CommentThreadGetPayload<{
  include: { createdBy: { select: { id: true; name: true; kind: true } }; comments: { include: { author: { select: { id: true; name: true; kind: true } } } } };
}>;

export function threadRow(t: ThreadWithComments, me: string) {
  return {
    id: t.id,
    findingId: t.findingId,
    field: t.field,
    quote: t.quote,
    visibility: t.visibility,
    resolved: t.resolved,
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    createdBy: t.createdBy,
    /** A plugin brought it here. What is answered in Flawtrail stays there. */
    outside: !!t.outsideKey,
    comments: t.comments.map((c) => ({ id: c.id, body: c.body, author: c.author, from: c.from, createdAt: c.createdAt.toISOString(), editedAt: c.editedAt?.toISOString() ?? null, mine: c.author.id === me })),
  };
}

export interface ThreadAccess {
  user: SessionUser;
  thread: { id: string; engagementId: string; findingId: string | null; visibility: string; createdById: string; resolved: boolean };
  finding: { id: string; number: number | null; title: string; systemId: string | null } | null;
  canComment: boolean;
  /** Resolve and delete others' threads. */
  canModerate: boolean;
}

export async function requireThread(event: H3Event, id: string, what = "That thread"): Promise<ThreadAccess> {
  const user = await requireUser(event);
  const t = await prisma.commentThread.findUnique({ where: { id } });
  if (!t) notFound(what);
  if (t.findingId) {
    const f = await prisma.finding.findUniqueOrThrow({ where: { id: t.findingId } });
    const a = await findingAccessFor(user, f);
    if (!a || (t.visibility === "internal" && !a.canSeeInternal)) notFound(what);
    return { user, thread: t, finding: f, canComment: a.canComment, canModerate: a.canEdit || a.canReview || a.engagement.canManage || a.canRemediate };
  }
  const e = await prisma.engagement.findUniqueOrThrow({ where: { id: t.engagementId } });
  const a = await engagementAccessFor(user, e);
  if (!a || a.view !== "full") notFound(what);
  return { user, thread: t, finding: null, canComment: can(user, "comments.write"), canModerate: a.canWrite || a.canManage };
}

/** A note that goes with a remediation step, as a shared comment both sides see. */
export async function remediationNote(tx: Prisma.TransactionClient, f: { id: string; engagementId: string }, userId: string, body: string | undefined) {
  if (!body?.trim()) return;
  await tx.commentThread.create({ data: { engagementId: f.engagementId, findingId: f.id, visibility: "shared", createdById: userId, comments: { create: { authorId: userId, body: body.trim() } } } });
}
