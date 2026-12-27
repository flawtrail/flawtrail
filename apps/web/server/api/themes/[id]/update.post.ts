import { z } from "zod";

const body = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) });

export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  if (t.archived) throw createError({ statusCode: 409, statusMessage: "Restore the theme before updating it." });
  const { sha256 } = await readValid(event, body);
  const r = await updateTheme(user, t, sha256);
  await recordActivity(event, { actor: user.id, action: "upgraded_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, version: r.version, kept: r.kept } });
  return { ...(await themeSummary(t.id, user)), nothingNew: r.nothingNew };
});
