import { always } from "@flawtrail/db";

// Report comments: threads on report sections (field = section id).
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const rows = await db.CommentThread.where({ engagementId: id, findingId: null })
    .orderBy((c) => c.createdAt.asc())
    .include("createdBy", (u) => always(u.select("id", "name", "kind")))
    .include("comments", (c) => c.orderBy((co) => co.createdAt.asc()).include("author", (u) => always(u.select("id", "name", "kind"))))
    .all();
  return { items: threadRows(rows, a.user.id, { internal: true, resolves: resolvesInReport(a) }), canComment: can(a.user, "comments.write") };
});
