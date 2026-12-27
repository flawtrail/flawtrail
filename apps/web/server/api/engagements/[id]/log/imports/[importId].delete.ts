// Takes back an import, with everything that came from that file.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const where = { engagementId: id, importId: param(event, "importId") };
  const first = await prisma.logEntry.findFirst({ where, select: { authorId: true } });
  if (!first) notFound("That import");
  if (first.authorId !== a.user.id && !a.canManage) deny("You can only take back your own imports.");
  const { count } = await prisma.logEntry.deleteMany({ where });
  await recordActivity(event, { actor: a.user, action: "deleted_log", entityType: "engagement", entityId: id, engagementId: id, metadata: { entries: count, what: "an import" } });
  return { removed: count };
});
