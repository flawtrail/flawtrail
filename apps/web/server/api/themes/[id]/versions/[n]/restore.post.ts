import { there } from "@flawtrail/db";

// Copy a published version back into the draft. Publish it to make it current.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const n = Number(param(event, "n"));
  const v = await db.ThemeVersion.first({ themeId: t.id, number: n });
  if (!v) notFound("That version");
  there(await db.Theme.where({ id: t.id }).updateFirst({ draft: v.tokens, origin: publishedOrigin(v.origin), agentChange: null }));
  await recordActivity(event, { actor: user.id, action: "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, restoredVersion: n } });
  return themeSummary(t.id, user);
});
