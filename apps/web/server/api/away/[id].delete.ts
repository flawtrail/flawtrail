export default defineEventHandler(async (event) => {
  await requireUser(event);
  const away = await db.TimeAway.first({ id: param(event) });
  if (!away) throw sayError(404, "missing.this");
  // Also when it was turned off meanwhile: what is about somebody can always go.
  const { user } = await awayPerson(event, away.userId);
  if (away.pluginId) throw sayError(409, "away.elsewhere");
  await db.TimeAway.where({ id: away.id }).deleteAndCount();
  await recordActivity(event, { actor: user, action: "updated_time_away", entityType: "user", entityId: away.userId });
  return { ok: true };
});
