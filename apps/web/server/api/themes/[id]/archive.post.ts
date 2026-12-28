import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ archived: z.boolean() });

// Themes are archived, never deleted: delivered reports keep their pinned
// versions, and archived themes can be brought back.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const { archived } = await readValid(event, body);
  if (archived && t.isDefault) throw createError({ statusCode: 409, statusMessage: "Choose another default theme first." });
  there(await db.Theme.where({ id: t.id }).updateFirst({ archived }));
  await recordActivity(event, { actor: user.id, action: archived ? "deleted_theme" : "updated_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, archived } });
  return themeSummary(t.id, user);
});
