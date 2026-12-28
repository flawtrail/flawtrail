import { parseThemeTokens } from "@flawtrail/core";
import { count } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const t = await getTheme(param(event));
  if (!(await count(db.Theme.where({ id: t.id }).where(themeScope(user))))) notFound("That theme");
  const versions = await db.ThemeVersion.where({ themeId: t.id })
    .orderBy((t) => t.number.desc())
    .select("id", "number", "note", "createdAt", "createdById")
    .include("reports", (r) => r.where((re) => re.engagement.some(wall(user))).count())
    .include("keptBy", (e) => e.where(wall(user)).count())
    .all();
  const authors = await db.User.where((u) => u.id.in(versions.map((v) => v.createdById).filter((x): x is string => !!x))).select("id", "name").all();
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
      pinnedBy: v.reports,
      /** Engagements whose report stays on it. */
      keptBy: v.keptBy,
    })),
  };
});
