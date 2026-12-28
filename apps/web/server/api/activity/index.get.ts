// The audit log: who did what, when, from where, and through which API token.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "audit.view");
  const q = queryValid(event, auditQuery);
  const rows = await db.ActivityEvent.where(auditWhere(q)).orderBy([(a) => a.createdAt.desc(), (a) => a.id.desc()]).limit(q.limit + 1).with(auditInclude).all();
  const page = rows.slice(0, q.limit);
  const tokens = await tokensFor(page);
  return {
    rows: page.map((r) => auditRow(r, tokens)),
    nextCursor: rows.length > q.limit ? encodeCursor(page.at(-1)!) : null,
    filters: ACTIVITY_FILTERS,
  };
});
