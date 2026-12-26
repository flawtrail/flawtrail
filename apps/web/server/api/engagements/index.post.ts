import { ENGAGEMENT_TYPES, defaultReportSections, parseThemeTokens } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({
  title: z.string().trim().min(1).max(200),
  type: z.enum(ENGAGEMENT_TYPES),
  summary: z.string().trim().max(4000).default(""),
  startDate: z.coerce.date().nullable().optional(),
  endDate: z.coerce.date().nullable().optional(),
  /** Who it is for (null: the organisation itself). */
  customerId: z.string().max(64).nullable().default(null),
  vendorId: z.string().max(64).nullable().optional(),
  leadId: z.string().max(64).nullable().optional(),
  systemIds: z.array(z.string().max(64)).max(50).default([]),
  themeId: z.string().max(64).nullable().optional(),
  label: z.string().max(60).optional(),
  language: z.enum(["en", "nb"]).optional(),
  checklistTemplateIds: z.array(z.string().max(64)).max(10).default([]),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "engagements.manage");
  const b = await readValid(event, body);
  if (b.startDate && b.endDate && b.endDate < b.startDate) throw createError({ statusCode: 400, statusMessage: "The test period ends before it starts." });
  const customer = await requireCustomer(user, b.customerId);
  const themeId = b.themeId === undefined ? customer?.themeId : b.themeId;
  const [lead, systems, vendor, theme, org, checklists] = await Promise.all([
    b.leadId ? prisma.user.findFirst({ where: { AND: [{ id: b.leadId, isActive: true, kind: "human" }, staffFor(b.customerId)] } }) : null,
    requireSystems(user, b.systemIds, b.customerId),
    b.vendorId ? prisma.vendor.findFirst({ where: { id: b.vendorId, archived: false } }) : null,
    (themeId ? await prisma.theme.findFirst({ where: { AND: [{ id: themeId, archived: false }, themeScope(user)] } }) : null) ?? prisma.theme.findFirst({ where: { isDefault: true, archived: false } }),
    orgSettings(),
    prisma.checklistTemplate.findMany({ where: { id: { in: b.checklistTemplateIds }, archived: false } }),
  ]);
  if (b.leadId && !lead) throw createError({ statusCode: 400, statusMessage: customer ? `Choose an active person who works for ${customer.name} as lead.` : "Choose an active person as lead." });
  if (b.vendorId && !vendor) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });

  const code = await nextEngagementCode(b.type, customer?.key);
  const leadId = lead?.id ?? user.id;
  const labels = theme ? parseThemeTokens(theme.draft).labels : [];
  const label = b.label ?? labels.find((l) => l.key === "confidential")?.key ?? labels[0]?.key ?? "confidential";
  const e = await prisma.engagement.create({
    data: {
      code,
      title: b.title,
      type: b.type,
      summary: b.summary,
      startDate: b.startDate ?? null,
      endDate: b.endDate ?? null,
      customerId: customer?.id ?? null,
      vendorId: vendor?.id ?? null,
      themeId: theme?.id ?? null,
      label,
      language: b.language ?? org.defaultLanguage,
      createdById: user.id,
      members: { create: [{ userId: leadId, role: "lead" }] },
      systems: { create: systems.map((s) => ({ systemId: s.id })) },
      sections: { create: defaultReportSections().map((s, i) => ({ title: s.title, content: s.content as object, order: i })) },
      checklists: {
        create: checklists.map((c) => ({
          templateId: c.id,
          name: c.name,
          items: { create: checklistItems(c.items).map((it, i) => ({ ...it, order: i })) },
        })),
      },
    },
  });
  await recordActivity(event, { actor: user, action: "created_engagement", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { code, title: e.title, type: e.type, ...(customer ? { customer: customer.name } : {}) } });
  return { id: e.id, code };
});
