import type { ThemeOrigin } from "@flawtrail/core";

// A file of a theme that is here already, as the draft of that one: somebody who
// makes a theme in a folder brings it back like this, again and again. Reports get
// it once it is published.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  if (t.archived) throw sayError(409, "theme.restoreFirst");
  const file = readThemeUpload(await readBody<unknown>(event));
  if ("shared" in file) {
    const { id } = (t.origin ?? {}) as Partial<ThemeOrigin>;
    if (id && id !== file.shared.id) throw sayError(409, "theme.otherFile", { name: t.name });
    const r = await takeVersion(user, t, file.shared, file.from);
    if (!r.same) await recordActivity(event, { actor: user.id, action: "upgraded_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, version: r.version, kept: r.kept } });
    return r;
  }
  const { same } = await replaceDraft(user, t, file.exported, file.theme);
  if (!same) await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, imported: true } });
  return { same, nothingNew: same };
});
