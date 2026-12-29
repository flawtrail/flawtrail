import { NARRATIVE_KEYS, THEME_COMPONENT_PREFIX, componentNames, findingRef, missingComponents, type DocNode } from "@flawtrail/core";
import { and, everything, sql, there } from "@flawtrail/db";

// Where reports use the components of their theme. Another theme, or a newer
// version of the same one, doesn't have to have them.

/** Reports that follow this theme and that this person can open. One that stays on a version has that version's components, whatever happens to the theme. */
const followers = (t: { id: string; isDefault: boolean }, user: SessionUser) =>
  db.Engagement.where(wall(user))
    .where(fullScope(user))
    .where(usesTheme(t))
    .where((e) => e.themeVersionId.isNull())
    .where((e) => e.lock.eq(""));

export interface ThemeComponentUse {
  /** Sections and findings. */
  places: number;
  reports: { id: string; code: string; title: string; places: number }[];
}

/**
 * How often each of a theme's own components is used in the reports that follow it: `names` as the theme
 * has them, without `theme-`. Only reports that `user` can open count, so somebody who doesn't see them
 * all has to be told that there can be more.
 */
export async function themeComponentUsage(user: SessionUser, theme: { id: string; isDefault: boolean }, names: string[]): Promise<Record<string, ThemeComponentUse>> {
  const usage: Record<string, ThemeComponentUse> = Object.fromEntries(names.map((n) => [n, { places: 0, reports: [] }]));
  const reports = names.length ? await followers(theme, user).orderBy((e) => e.updatedAt.desc()).select("id", "code", "title").all() : [];
  if (!reports.length) return usage;
  const rows = await db.rows(
    sql`
    WITH c AS (SELECT name, ('%"name": "' || ${THEME_COMPONENT_PREFIX}::text || name || '"%') AS pat FROM unnest(${names}::text[]) AS t(name)),
    texts AS (
      SELECT s."engagementId" AS id, s.content::text AS body FROM "ReportSection" s WHERE s."engagementId" = ANY(${reports.map((r) => r.id)}::text[])
      UNION ALL
      SELECT f."engagementId", concat_ws(' ', f.description::text, f.impact::text, f.steps::text, f.recommendation::text) FROM "Finding" f WHERE f."engagementId" = ANY(${reports.map((r) => r.id)}::text[])
    )
    SELECT c.name, texts.id, COUNT(*) AS n FROM c JOIN texts ON texts.body LIKE c.pat GROUP BY c.name, texts.id`,
    { name: "text", id: "text", n: "bigint" },
  );
  for (const r of reports) {
    for (const row of rows.filter((x) => x.id === r.id)) {
      const use = usage[row.name]!;
      use.places += Number(row.n);
      use.reports.push({ ...r, places: Number(row.n) });
    }
  }
  return usage;
}

export interface MissingComponents {
  kind: "section" | "finding";
  id: string;
  /** The title of the section, or the finding's reference. */
  where: string;
  /** What the text calls them: theme-risk-dashboard. */
  names: string[];
}

/**
 * The texts of an engagement's report that use a component it doesn't have. `theme`: as it would be
 * with the newest version of that one. `ready`: only what the next delivery holds.
 */
export async function missingInReport(engagementId: string, { theme, ready = false }: { theme?: { themeId: string | null }; ready?: boolean } = {}): Promise<MissingComponents[]> {
  await collabRooms.flush(`report:${engagementId}`);
  const [engagement, library, sections, findings] = await Promise.all([
    db.Engagement.where({ id: engagementId }).select("themeId", "themeVersionId").first(),
    db.ComponentDefinition.select("name").all(),
    db.ReportSection.where({ engagementId }).orderBy((s) => s.order.asc()).select("id", "title", "content").all(),
    db.Finding.where({ engagementId })
      .where((f) => (ready ? and(f.state.eq("ready"), f.number.isNotNull()) : everything()))
      .orderBy([(f) => f.number.asc(), (f) => f.createdAt.asc()])
      .select("id", "number", "title", ...NARRATIVE_KEYS)
      .all(),
  ]);
  const { tokens } = await themeTokensFor(theme ? { ...theme, themeVersionId: null } : there(engagement));
  const names = componentNames(tokens.code, library);
  const missing = (texts: unknown[]) => missingComponents({ type: "doc", content: texts.filter(Boolean) as DocNode[] }, names);
  return [
    ...sections.map((s) => ({ kind: "section" as const, id: s.id, where: s.title, names: missing([s.content]) })),
    ...findings.map((f) => ({ kind: "finding" as const, id: f.id, where: f.number ? findingRef(f.number) : f.title, names: missing(NARRATIVE_KEYS.map((k) => f[k])) })),
  ].filter((x) => x.names.length);
}
