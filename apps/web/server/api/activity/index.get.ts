// The audit log: who did what, when, from where, and through which API token.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "audit.view");
  const q = queryValid(event, auditQuery);
  const rows = await prisma.activityEvent.findMany({
    where: auditWhere(q),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: q.limit + 1,
    include: auditInclude,
  });
  const page = rows.slice(0, q.limit);
  const tokens = await tokensFor(page);
  return {
    rows: page.map((r) => auditRow(r, tokens)),
    nextCursor: rows.length > q.limit ? encodeCursor(page.at(-1)!) : null,
    filters: ACTIVITY_FILTERS,
  };
});
