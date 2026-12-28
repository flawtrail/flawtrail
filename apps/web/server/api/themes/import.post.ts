import { isBuiltinFontName, themeExportSchema } from "@flawtrail/core";
import { THEME_FORMAT, writeTheme } from "@flawtrail/plugin-kit/theme";
import { hashOf } from "@flawtrail/plugin-kit/package";
import { checkSharedTheme } from "@flawtrail/renderer/custom";
import { flawtrailVersion } from "../../utils/plugins/version";
import { count, json } from "@flawtrail/db";

// A theme from a file: one exported here or in another installation, as it
// was, or one made for sharing, which then gets this organisation's name and
// logo. Its assets are stored again and the theme points at those.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const raw = await readBody<unknown>(event);
  const sent = typeof raw === "string" ? parse(raw) : raw;

  if ((sent as { format?: unknown } | null)?.format === THEME_FORMAT) {
    const { theme: file } = openTheme(JSON.stringify(sent), flawtrailVersion());
    // Written again it is the same file, so it is recognised when it is on the list.
    const { theme, components } = await installTheme(user, file, { source: "file", sha256: hashOf(writeTheme(file)), trust: "private" });
    await recordActivity(event, { actor: user.id, action: "imported_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, components } });
    return themeSummary(theme.id, user);
  }

  const parsed = themeExportSchema.safeParse(sent);
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: "That isn't a theme file." });
  const file = parsed.data;
  const checked = checkSharedTheme({ tokens: {}, components: file.components, assets: [] });
  if (!checked.ok) throw createError({ statusCode: 400, statusMessage: checked.problems[0]!.slice(0, 300) });
  const given = validTokens(file.tokens);
  const taken = given.fonts.custom.find((f) => isBuiltinFontName(f.family));
  if (taken) throw createError({ statusCode: 400, statusMessage: `The font "${taken.family}" in this theme is already built in.` });
  const { tokens, components } = await placeTheme(user, { tokens: given, components: checked.theme.components }, file.assets);
  const existing = await count(db.Theme.where({ name: file.name }));
  const theme = await db.Theme.create({ name: existing ? `${file.name} (imported)` : file.name, description: file.description, draft: json(tokens), createdById: user.id });
  // The code may use components this installation doesn't have: it's kept as a draft to fix.
  if (!(await themeCodeIssues(tokens)).length) await publishThemeVersion(theme.id, "Imported", user.id);
  await recordActivity(event, { actor: user.id, action: "imported_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, components } });
  return themeSummary(theme.id, user);
});

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw createError({ statusCode: 400, statusMessage: "That isn't a theme file." });
  }
}
