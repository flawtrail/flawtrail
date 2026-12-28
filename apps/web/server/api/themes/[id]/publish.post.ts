import { z } from "zod";
import { and, there } from "@flawtrail/db";

const body = z.object({
  note: z.string().max(300).default(""),
  /** Engagements that stay on the version they have. */
  keep: z.array(z.string().max(64)).max(200).default([]),
});

export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const { note, keep } = await readValid(event, body);
  if (t.latestVersion && sameTokens(t.draft, t.latestVersion.tokens)) {
    throw createError({ statusCode: 409, statusMessage: "There are no changes to publish." });
  }
  const staying = keep.length && t.latestVersion ? (await reportsOn(t, user, (e) => and(e.id.in(keep), e.themeVersionId.isNull()))).filter((e) => e.may).map((e) => e.id) : [];
  if (new Set(keep).size !== staying.length) throw createError({ statusCode: 409, statusMessage: "One of the reports you left out has changed. Review the list again." });
  await requireWorkingCode(validTokens(t.draft));
  const v = await publishThemeVersion(t.id, note, user.id, staying);
  there(await db.Theme.where({ id: t.id }).updateFirst({ origin: publishedOrigin(t.origin) }));
  await recordActivity(event, { actor: user.id, action: "published_theme", entityType: "theme", entityId: t.id, metadata: { name: t.name, version: v.number } });
  for (const id of staying) await recordActivity(event, { actor: user.id, action: "updated_engagement", entityType: "engagement", entityId: id, engagementId: id, metadata: { changed: ["themeVersion"] } });
  return themeSummary(t.id, user);
});
