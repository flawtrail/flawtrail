export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const row = await prisma.snippet.findUnique({ where: { id: param(event) } });
  if (!row) notFound("That snippet");
  await prisma.snippet.delete({ where: { id: row.id } });
  await recordActivity(event, { actor: user.id, action: "deleted_snippet", entityType: "snippet", entityId: row.id, metadata: { name: row.name } });
  return { ok: true };
});
