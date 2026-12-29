import { there } from "@flawtrail/db";

// The default theme is used by new engagements and by engagements without one.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  if (t.archived) throw createError({ statusCode: 409, statusMessage: "An archived theme can't be the default." });
  if (!t.latestVersion) throw sayError(409, "theme.publishFirst");
  await db.transaction(async (tx) => {
    await tx.Theme.where({ isDefault: true }).updateAndCount({ isDefault: false });
    there(await tx.Theme.where({ id: t.id }).updateFirst({ isDefault: true }));
  });
  await recordActivity(event, { actor: user.id, action: "set_default_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name } });
  return themeSummary(t.id, user);
});
