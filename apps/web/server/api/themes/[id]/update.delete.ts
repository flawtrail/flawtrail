// Back to the draft from before the update, as long as it isn't published.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  await undoUpdate(t);
  await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, undidUpdate: true } });
  return themeSummary(t.id, user);
});
