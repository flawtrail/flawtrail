import { always, and, everything } from "@flawtrail/db";

// Discussion on a finding. Internal threads are the team's; shared threads
// are where testers and system owners talk.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const rows = await db.CommentThread.where((c) => and(c.findingId.eq(id), a.canSeeInternal ? everything() : c.visibility.eq("shared")))
    .orderBy((c) => c.createdAt.asc())
    .include("createdBy", (u) => always(u.select("id", "name", "kind")))
    .include("comments", (c) => c.orderBy((x) => x.createdAt.asc()).include("author", (u) => always(u.select("id", "name", "kind"))))
    .all();
  return { items: threadRows(rows, a.user.id, { internal: a.canSeeInternal, resolves: resolvesOnFinding(a) }), canComment: a.canComment, canSeeInternal: a.canSeeInternal };
});
