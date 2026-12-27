export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const copy = await prisma.theme.create({ data: { name: `${t.name} (copy)`.slice(0, 120), description: t.description, draft: t.draft as object, origin: publishedOrigin(t.origin), createdById: user.id } });
  // A draft with a mistake in its code is copied, but stays a draft.
  if (!(await themeCodeIssues(validTokens(t.draft))).length) await publishThemeVersion(copy.id, `Copied from ${t.name}`, user.id);
  await recordActivity(event, { actor: user.id, action: "duplicated_theme", entityType: "theme", entityId: copy.id, metadata: { from: t.id, name: copy.name } });
  return themeSummary(copy.id, user);
});
