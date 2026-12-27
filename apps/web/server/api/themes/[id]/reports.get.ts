import { OPEN_ENGAGEMENTS } from "@flawtrail/core";

// The reports being worked on that have this theme: those that change when a
// version of it is published, and those that stay on the version they have.
// `more` counts the ones this person can't open.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  const t = await getTheme(param(event));
  const being = { AND: [wall(user), usesTheme(t), { status: { in: OPEN_ENGAGEMENTS } }] };
  const [mine, all, kept] = await Promise.all([
    prisma.engagement.findMany({ where: { AND: [being, fullScope(user)] }, orderBy: [{ updatedAt: "desc" }], take: 200, select: { id: true, code: true, title: true, status: true, themeVersion: { select: { number: true } } } }),
    prisma.engagement.count({ where: being }),
    prisma.engagement.count({ where: { AND: [being, { themeVersionId: { not: null } }] } }),
  ]);
  const stay = mine.filter((e) => e.themeVersion);
  const change = mine.filter((e) => !e.themeVersion);
  const row = ({ themeVersion, ...e }: (typeof mine)[number]) => ({ ...e, version: themeVersion?.number ?? null });
  return {
    change: { items: change.map(row), more: all - kept - change.length },
    stay: { items: stay.map(row), more: kept - stay.length },
  };
});
