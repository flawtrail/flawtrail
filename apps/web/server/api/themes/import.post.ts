import { count, json } from "@flawtrail/db";

// A theme from a file: one exported here or in another installation, as it
// was, or one made for sharing, which then gets this organisation's name and
// logo. Its assets are stored again and the theme points at those.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const file = readThemeUpload(await readBody<unknown>(event));
  if ("shared" in file) {
    const { theme, components } = await installTheme(user, file.shared, file.from);
    await recordActivity(event, { actor: user.id, action: "imported_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, components } });
    return themeSummary(theme.id, user);
  }

  const { name, description, assets } = file.exported;
  const { tokens, components } = await placeTheme(user, file.theme, assets);
  const existing = await count(db.Theme.where({ name }));
  const theme = await db.Theme.create({ name: existing ? `${name} (imported)` : name, description, draft: json(tokens), createdById: user.id });
  // The code may use components this installation doesn't have: it's kept as a draft to fix.
  if (!(await themeCodeIssues(tokens)).length) await publishThemeVersion(theme.id, "Imported", user.id);
  await recordActivity(event, { actor: user.id, action: "imported_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, components } });
  return themeSummary(theme.id, user);
});
