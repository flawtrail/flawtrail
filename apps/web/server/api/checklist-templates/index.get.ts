import { z } from "zod";

const query = z.object({ archived: z.enum(["0", "1"]).default("0") });

// Test checklists (WSTG, API Top 10, MASVS …) that engagements start from.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const { archived } = queryValid(event, query);
  const rows = await prisma.checklistTemplate.findMany({ where: { archived: archived === "1" }, orderBy: { name: "asc" }, include: { _count: { select: { checklists: { where: { engagement: wall(user) } } } } } });
  return rows.map((r) => {
    const items = templateChecklistItems(r.items);
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      archived: r.archived,
      items: items.length,
      sections: [...new Set(items.map((i) => i.section).filter(Boolean))],
      usedBy: r._count.checklists,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
});
