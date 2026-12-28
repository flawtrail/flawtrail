import { BUILTIN_COMPONENT_NAMES, OPEN_ENGAGEMENTS, parseThemeTokens, safeParseThemeTokens, type ThemeTokens } from "@flawtrail/core";
import { always, and, json, nothing, or, there, type Where, everything } from "@flawtrail/db";
import { checkThemeCode, type ThemeIssue } from "@flawtrail/renderer/custom";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";
import type { KnownTheme } from "./theme-sources";

// Report themes: a mutable draft plus immutable published versions. Report
// previews render with the latest published version; delivering a report
// pins the version it was delivered with, so later theme changes never alter
// what was delivered.

export async function getTheme(id: string) {
  const t = await db.Theme.where({ id }).include("latestVersion").first();
  if (!t) notFound("That theme");
  return t;
}

/**
 * The version of a theme an engagement's report stays on, with what its
 * settings need of it; null when it follows its theme.
 */
export async function keptTheme(versionId: string | null) {
  const v = versionId ? await db.ThemeVersion.where({ id: versionId }).select("number", "tokens").include("theme", (t) => always(t.select("id", "name").include("latestVersion", (th) => th.select("number")))).first() : null;
  if (!v) return null;
  const { labels, findingFields } = parseThemeTokens(v.tokens);
  return { id: v.theme.id, name: v.theme.name, version: v.number, newest: v.theme.latestVersion?.number ?? v.number, labels: labels.map(({ key, name }) => ({ key, name })), asks: findingFields.map((f) => f.label) };
}

/** Prisma filter: engagements whose report has this theme. Those that chose none have the default, unless they stay on a version. */
export const usesTheme =
  (t: { id: string; isDefault: boolean }): Where<"Engagement"> =>
  (e) =>
    or(e.themeVersion.some({ themeId: t.id }), and(e.themeVersionId.isNull(), or(e.themeId.eq(t.id), t.isDefault ? e.themeId.isNull() : nothing())));

/** The reports being worked on that have this theme, for one person: `may` says of each whether they can change its settings. */
export async function reportsOn(t: { id: string; isDefault: boolean }, user: SessionUser, only: Where<"Engagement"> = everything) {
  const rows = await db.Engagement.where(wall(user))
    .where(usesTheme(t))
    .where((e) => e.status.in(OPEN_ENGAGEMENTS))
    .where(fullScope(user))
    .where(only)
    .orderBy((e) => e.updatedAt.desc())
    .limit(200)
    .select("id", "code", "title", "status", "lock")
    .include("themeVersion", (t) => t.select("number"))
    .include("members", (e) => e.where({ userId: user.id }).select("role"))
    .all();
  return rows.map(({ themeVersion, members, lock, ...e }) => ({ ...e, version: themeVersion?.number ?? null, may: !lock && managesEngagement(user, e.status, members[0]?.role) }));
}

export function validTokens(input: unknown): ThemeTokens {
  const r = safeParseThemeTokens(input);
  if (!r.success) {
    const first = r.error.issues[0];
    throw createError({ statusCode: 400, statusMessage: `Theme isn't valid: ${first ? `${first.path.join(".")} ${first.message}` : "unknown problem"}` });
  }
  return r.data;
}

/** What's wrong with a theme's code, if it has any. Broken code can be saved as a draft but never published. */
export async function themeCodeIssues(tokens: ThemeTokens): Promise<ThemeIssue[]> {
  if (!tokens.code) return [];
  const custom = await db.ComponentDefinition.select("name").all();
  return checkThemeCode(tokens, [...BUILTIN_COMPONENT_NAMES, ...custom.map((c) => c.name)]);
}

export async function requireWorkingCode(tokens: ThemeTokens) {
  const issues = await themeCodeIssues(tokens);
  const first = issues[0];
  if (first) throw createError({ statusCode: 400, statusMessage: `Fix the theme's code first. ${first.file}, line ${first.line}: ${first.message}`, data: { issues } });
}

/** Publish the draft as the next version and make it the one reports use, apart from the engagements in `keep`: they stay on the one before. */
export async function publishThemeVersion(themeId: string, note: string, userId: string | null, keep: string[] = []) {
  return db.transaction(async (tx) => {
    const theme = there(await tx.Theme.first({ id: themeId }));
    const last = await tx.ThemeVersion.where({ themeId }).orderBy((t) => t.number.desc()).select("number").first();
    const v = await tx.ThemeVersion.create({ themeId, number: (last?.number ?? 0) + 1, tokens: json(parseThemeTokens(theme.draft)), note: note.slice(0, 300), createdById: userId, origin: publishedOrigin(theme.origin) });
    if (keep.length) await tx.Engagement.where((e) => e.id.in(keep)).updateAndCount({ themeVersionId: theme.latestVersionId });
    there(await tx.Theme.where({ id: themeId }).updateFirst({ latestVersionId: v.id }));
    return v;
  });
}

export function sameTokens(a: unknown, b: unknown): boolean {
  return JSON.stringify(parseThemeTokens(a)) === JSON.stringify(parseThemeTokens(b));
}

/** `all`: the themes there are to have, when more than one is looked up. */
export async function themeSummary(id: string, reader: SessionUser, all?: KnownTheme[]) {
  const t = there(await db.Theme.where({ id })
    .include("latestVersion", (t) => t.select("number", "createdAt", "tokens"))
    .include("engagements", (e) => e.where(wall(reader)).count())
    .first());
  const draft = parseThemeTokens(t.draft);
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    isDefault: t.isDefault,
    archived: t.archived,
    updatedAt: t.updatedAt.toISOString(),
    version: t.latestVersion ? { number: t.latestVersion.number, date: t.latestVersion.createdAt.toISOString() } : null,
    unpublished: !t.latestVersion || !sameTokens(t.draft, t.latestVersion.tokens),
    engagements: t.engagements,
    ...(await originSummary(t.origin, draft, all)),
    primary: draft.colors.primary,
    coverLayout: draft.cover.layout,
    usesCode: !!draft.code,
  };
}

export async function requireThemes(event: H3Event) {
  return requirePermission(event, "themes.manage");
}
