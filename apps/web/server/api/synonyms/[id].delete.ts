export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "library.manage");
  const id = param(event);
  const old = await prisma.synonymGroup.findUnique({ where: { id } });
  if (!old) notFound("That group");
  await prisma.synonymGroup.delete({ where: { id } });
  await recordActivity(event, { actor: user, action: "updated_synonyms", entityType: "synonym", entityId: id, metadata: { removed: old.terms } });
  return { ok: true };
});
