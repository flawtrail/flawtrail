// The default theme is used by new engagements and by engagements without one.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  if (t.archived) throw createError({ statusCode: 409, statusMessage: "An archived theme can't be the default." });
  await prisma.$transaction([prisma.theme.updateMany({ where: { isDefault: true }, data: { isDefault: false } }), prisma.theme.update({ where: { id: t.id }, data: { isDefault: true } })]);
  await recordActivity(event, { actor: user.id, action: "set_default_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name } });
  return themeSummary(t.id, user);
});
