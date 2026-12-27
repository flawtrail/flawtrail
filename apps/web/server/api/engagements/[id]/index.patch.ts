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
    vendorId: z.string().max(64).nullable(),
    startDate: z.coerce.date().nullable(),
    endDate: z.coerce.date().nullable(),
    fields: z.record(z.string(), z.unknown()),
    aiExcluded: z.boolean(),
    pluginsExcluded: z.boolean(),
  })
  .partial();

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const b = await readValid(event, body);
  const start = b.startDate !== undefined ? b.startDate : a.engagement.startDate;
  const end = b.endDate !== undefined ? b.endDate : a.engagement.endDate;
  if (start && end && end < start) throw createError({ statusCode: 400, statusMessage: "The test period ends before it starts." });
  if (b.language) checkReportLanguage(b.language, a.engagement.language);
  if (b.themeId && !(await prisma.theme.findFirst({ where: { AND: [{ id: b.themeId, archived: false }, themeScope(a.user)] } }))) throw createError({ statusCode: 400, statusMessage: "That theme doesn't exist." });
  if (b.vendorId && !(await prisma.vendor.findFirst({ where: { id: b.vendorId, archived: false } }))) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });
  if (b.fields) b.fields = mergeFields(await ownFieldsOf("engagement"), a.engagement.fields, b.fields);
  await prisma.engagement.update({ where: { id }, data: { ...b, fields: b.fields as object | undefined } });
  await recordActivity(event, { actor: a.user, action: "updated_engagement", entityType: "engagement", entityId: id, engagementId: id, metadata: { changed: Object.keys(b) } });
  return { ok: true };
});
