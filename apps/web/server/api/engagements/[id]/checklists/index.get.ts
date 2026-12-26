import { findingRef } from "@flawtrail/core";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  const rows = await prisma.engagementChecklist.findMany({
    where: { engagementId: id },
    orderBy: { createdAt: "asc" },
    include: { items: { orderBy: { order: "asc" }, include: { finding: { select: { id: true, number: true, title: true, severity: true } } } } },
  });
  return {
    canEdit: a.canWrite,
    items: rows.map((c) => ({
      id: c.id,
      name: c.name,
      templateId: c.templateId,
      items: c.items.map((i) => ({
        id: i.id,
        ref: i.ref,
        section: i.section,
        title: i.title,
        guidance: i.guidance,
        status: i.status,
        note: i.note,
        updatedAt: i.updatedAt.toISOString(),
        finding: i.finding ? { id: i.finding.id, ref: i.finding.number ? findingRef(i.finding.number) : null, title: i.finding.title, severity: i.finding.severity } : null,
      })),
    })),
  };
});
