import { parseThemeTokens } from "@flawtrail/core";

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const t = await getTheme(param(event));
  if (!(await prisma.theme.count({ where: { AND: [{ id: t.id }, themeScope(user)] } }))) notFound("That theme");
  const versions = await prisma.themeVersion.findMany({
    where: { themeId: t.id },
    orderBy: { number: "desc" },
    select: { id: true, number: true, note: true, createdAt: true, createdById: true, _count: { select: { reports: { where: { engagement: wall(user) } }, keptBy: { where: wall(user) } } } },
  });
  const authors = await prisma.user.findMany({ where: { id: { in: versions.map((v) => v.createdById).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
  const nameOf = new Map(authors.map((a) => [a.id, a.name]));
  return {
    ...(await themeSummary(t.id, user)),
    draft: parseThemeTokens(t.draft),
    published: t.latestVersion ? parseThemeTokens(t.latestVersion.tokens) : null,
    versions: versions.map((v) => ({
      number: v.number,
      note: v.note,
      date: v.createdAt.toISOString(),
      author: v.createdById ? (nameOf.get(v.createdById) ?? "") : "",
      current: v.id === t.latestVersionId,
      pinnedBy: v._count.reports,
      /** Engagements whose report stays on it. */
      keptBy: v._count.keptBy,
    })),
  };
});
