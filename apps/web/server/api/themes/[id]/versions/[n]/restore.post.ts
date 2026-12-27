// Copy a published version back into the draft. Publish it to make it current.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const n = Number(param(event, "n"));
  const v = await prisma.themeVersion.findUnique({ where: { themeId_number: { themeId: t.id, number: n } } });
  if (!v) notFound("That version");
  await prisma.theme.update({ where: { id: t.id }, data: { draft: v.tokens as object, origin: publishedOrigin(v.origin) } });
  await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, restoredVersion: n } });
  return themeSummary(t.id, user);
});
