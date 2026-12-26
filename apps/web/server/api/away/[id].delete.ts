export default defineEventHandler(async (event) => {
  await requireUser(event);
  const away = await prisma.timeAway.findUnique({ where: { id: param(event) } });
  if (!away) notFound("That");
  // Also when it was turned off meanwhile: what is about somebody can always go.
  const { user } = await awayPerson(event, away.userId);
  if (away.pluginId) throw createError({ statusCode: 409, statusMessage: "This comes from another system and would be back after the next sync. Change it there." });
  await prisma.timeAway.deleteMany({ where: { id: away.id } });
  await recordActivity(event, { actor: user, action: "updated_time_away", entityType: "user", entityId: away.userId });
  return { ok: true };
});
