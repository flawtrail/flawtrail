import { parseThemeTokens, themeComponents } from "@flawtrail/core";
import { yesFirst } from "@flawtrail/db";
import { themeComponentForLibrary } from "@flawtrail/renderer/custom";

// The components themes bring along. They belong to their theme and only work in
// reports that use it; the library shows them, and can take over a copy.

const looks = (user: SessionUser) => db.Theme.where(themeScope(user)).where({ archived: false });

/** Every theme that has some, with what the list needs to know. The page asks for a theme itself to draw one. */
export async function themesWithComponents(user: SessionUser) {
  const themes = await looks(user)
    .orderBy([yesFirst((t) => t.isDefault), (t) => t.name.asc()])
    .select("id", "name", "draft")
    .include("latestVersion", (v) => v.select("tokens"))
    .all();
  return themes
    .map((t) => ({
      id: t.id,
      name: t.name,
      published: !!t.latestVersion,
      components: themeComponents(parseThemeTokens(t.latestVersion?.tokens ?? t.draft).code).map(({ name, tag, label, description, icon, inline, args, overrides }) => ({ name, tag, label, description, icon, inline, args, overrides })),
    }))
    .filter((t) => t.components.length);
}

/** One of them as the organisation's own would be written, and what it needs that only its theme has. */
export async function themeComponentAsOwn(user: SessionUser, themeId: string, name: string) {
  const theme = await looks(user).where({ id: themeId }).select("draft").include("latestVersion", (v) => v.select("tokens")).first();
  const code = theme && parseThemeTokens(theme.latestVersion?.tokens ?? theme.draft).code;
  const copy = code && themeComponentForLibrary(code, name);
  if (!copy) throw sayError(404, "missing.component");
  return copy;
}
