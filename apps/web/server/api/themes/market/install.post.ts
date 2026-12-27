import { z } from "zod";

const body = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) });

export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const { sha256 } = await readValid(event, body);
  const offer = (await themeOffers()).find((o) => o.sha256 === sha256);
  if (!offer) throw createError({ statusCode: 409, statusMessage: "That version isn't offered any more. Look at the list again." });
  if (offer.refused) throw createError({ statusCode: 409, statusMessage: offer.refused });
  const { theme: file, version } = await themeFile(sha256);
  const { theme, components } = await installTheme(user, file, { source: version.source, sha256, trust: version.trust });
  await recordActivity(event, { actor: user.id, action: "installed_theme", entityType: "theme", entityId: theme.id, metadata: { name: theme.name, from: file.id, version: file.version, publisher: file.publisher, trust: version.trust, components } });
  return { ...(await themeSummary(theme.id, user)), components };
});
