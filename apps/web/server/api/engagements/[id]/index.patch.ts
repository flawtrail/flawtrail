import { ENGAGEMENT_TYPES, languageSchema } from "@flawtrail/core";
import { z } from "zod";

const body = z
  .object({
    title: z.string().trim().min(1).max(200),
    type: z.enum(ENGAGEMENT_TYPES),
    summary: z.string().trim().max(4000),
    subtitle: z.string().trim().max(200),
    versionLabel: z.string().trim().max(20),
    label: z.string().max(60),
    language: languageSchema,
    themeId: z.string().max(64).nullable(),
    /** The version of its theme the report stays on; null follows the theme again. */
    keep: z.object({ themeId: z.string().max(64), version: z.number().int().min(1) }).nullable(),
    vendorId: z.string().max(64).nullable(),
    startDate: z.coerce.date().nullable(),
    endDate: z.coerce.date().nullable(),
    fields: z.record(z.string(), z.unknown()),
    aiExcluded: z.boolean(),
    pluginsExcluded: z.boolean(),
    agentsInReport: z.boolean(),
  })
  .partial();

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { keep, ...b } = await readValid(event, body);
  const start = b.startDate !== undefined ? b.startDate : a.engagement.startDate;
  const end = b.endDate !== undefined ? b.endDate : a.engagement.endDate;
  if (start && end && end < start) throw createError({ statusCode: 400, statusMessage: "The testing window ends before it starts." });
  if (b.language) checkReportLanguage(b.language, a.engagement.language);
  if (b.themeId && !(await prisma.theme.findFirst({ where: { AND: [{ id: b.themeId, archived: false }, themeScope(a.user)] } }))) throw createError({ statusCode: 400, statusMessage: "That theme doesn't exist." });
  if (b.vendorId && !(await prisma.vendor.findFirst({ where: { id: b.vendorId, archived: false } }))) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });
  if (b.fields) b.fields = mergeFields(await ownFieldsOf("engagement"), a.engagement.fields, b.fields);
  // Another theme starts with its newest version.
  const otherTheme = b.themeId !== undefined && b.themeId !== a.engagement.themeId;
  let themeVersionId: string | null | undefined = otherTheme ? null : undefined;
  if (keep === null) themeVersionId = null;
  else if (keep) {
    const now = otherTheme ? null : await keptTheme(a.engagement.themeVersionId);
    const themeId = now?.id ?? (otherTheme ? b.themeId : a.engagement.themeId) ?? (await prisma.theme.findFirst({ where: { isDefault: true, archived: false }, select: { id: true } }))?.id;
    if (keep.themeId !== themeId) throw createError({ statusCode: 409, statusMessage: "Somebody else has changed the report's theme. Reload the page." });
    const version = await prisma.themeVersion.findUnique({ where: { themeId_number: { themeId, number: keep.version } }, select: { id: true } });
    if (!version) throw createError({ statusCode: 400, statusMessage: `That theme has no version ${keep.version}.` });
    themeVersionId = version.id;
  }
  await prisma.engagement.update({ where: { id }, data: { ...b, themeVersionId, fields: b.fields as object | undefined } });
  await recordActivity(event, { actor: a.user, action: "updated_engagement", entityType: "engagement", entityId: id, engagementId: id, metadata: { changed: [...Object.keys(b), ...(keep === undefined ? [] : ["themeVersion"])] } });
  return { ok: true };
});
