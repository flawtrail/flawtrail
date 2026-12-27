import { z } from "zod";

const body = z.object({ note: z.string().max(300).default("") });

export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const { note } = await readValid(event, body);
  if (t.latestVersion && sameTokens(t.draft, t.latestVersion.tokens)) {
    throw createError({ statusCode: 409, statusMessage: "There are no changes to publish." });
  }
  await requireWorkingCode(validTokens(t.draft));
  const v = await publishThemeVersion(t.id, note, user.id);
  await prisma.theme.update({ where: { id: t.id }, data: { origin: publishedOrigin(t.origin) } });
  await recordActivity(event, { actor: user.id, action: "published_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, version: v.number } });
  return themeSummary(t.id, user);
});
