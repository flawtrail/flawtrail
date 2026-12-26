import { z } from "zod";

const query = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(60).optional(),
  archived: z.enum(["0", "1"]).default("0"),
});

// The finding template library. Testers read it when they write findings;
// library.manage keeps it.
export default defineEventHandler(async (event) => {
  const user = await requireLibraryRead(event);
  const q = queryValid(event, query);
  const terms = q.q ? await searchTerms(q.q) : [];
  const rows = await prisma.findingTemplate.findMany({
    where: {
      archived: q.archived === "1",
      ...(q.category ? { category: q.category } : {}),
      ...(q.q
        ? { OR: [...terms.map((t) => ({ title: { contains: t, mode: "insensitive" as const } })), { cwe: q.q.replace(/^CWE-/i, "") }, { tags: { hasSome: terms } }, { category: { contains: q.q, mode: "insensitive" as const } }] }
        : {}),
    },
    orderBy: [{ category: "asc" }, { title: "asc" }],
    select: { id: true, title: true, category: true, severity: true, cvssVector: true, cwe: true, owasp: true, tags: true, language: true, archived: true, updatedAt: true, _count: { select: { findings: { where: { engagement: wall(user) } } } } },
  });
  const categories = await prisma.findingTemplate.groupBy({ by: ["category"], where: { archived: false }, _count: { _all: true }, orderBy: { category: "asc" } });
  return {
    templates: rows.map((r) => templateSummary(r, r._count.findings)),
    categories: categories.map((c) => ({ name: c.category, count: c._count._all })),
  };
});
