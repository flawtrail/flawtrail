import { BUILTIN_COMPONENT_NAMES, OPEN_ENGAGEMENTS, parseThemeTokens, safeParseThemeTokens, type ThemeTokens } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { checkThemeCode, type ThemeIssue } from "@flawtrail/renderer/custom";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";
import type { KnownTheme } from "./theme-sources";

// Report themes: a mutable draft plus immutable published versions. Report
// previews render with the latest published version; delivering a report
// pins the version it was delivered with, so later theme changes never alter
// what was delivered.

export async function getTheme(id: string) {
  const t = await prisma.theme.findUnique({ where: { id }, include: { latestVersion: true } });
  if (!t) notFound("That theme");
  return t;
}

/**
 * The version of a theme an engagement's report stays on, with what its
 * settings need of it; null when it follows its theme.
 */
export async function keptTheme(versionId: string | null) {
  const v = versionId ? await prisma.themeVersion.findUnique({ where: { id: versionId }, select: { number: true, tokens: true, theme: { select: { id: true, name: true, latestVersion: { select: { number: true } } } } } }) : null;
  if (!v) return null;
  const { labels, findingFields } = parseThemeTokens(v.tokens);
  return { id: v.theme.id, name: v.theme.name, version: v.number, newest: v.theme.latestVersion?.number ?? v.number, labels: labels.map(({ key, name }) => ({ key, name })), asks: findingFields.map((f) => f.label) };
}

/** Prisma filter: engagements whose report has this theme. Those that chose none have the default, unless they stay on a version. */
export const usesTheme = (t: { id: string; isDefault: boolean }): Prisma.EngagementWhereInput => ({
  OR: [{ themeVersion: { themeId: t.id } }, { themeVersionId: null, themeId: t.id }, ...(t.isDefault ? [{ themeVersionId: null, themeId: null }] : [])],
});

/** The reports being worked on that have this theme, for one person: `may` says of each whether they can change its settings. */
export async function reportsOn(t: { id: string; isDefault: boolean }, user: SessionUser, only: Prisma.EngagementWhereInput = {}) {
  const rows = await prisma.engagement.findMany({
    where: { AND: [wall(user), usesTheme(t), { status: { in: OPEN_ENGAGEMENTS } }, fullScope(user), only] },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, code: true, title: true, status: true, lock: true, themeVersion: { select: { number: true } }, members: { where: { userId: user.id }, select: { role: true } } },
  });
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
  const custom = await prisma.componentDefinition.findMany({ select: { name: true } });
  return checkThemeCode(tokens, [...BUILTIN_COMPONENT_NAMES, ...custom.map((c) => c.name)]);
}

export async function requireWorkingCode(tokens: ThemeTokens) {
  const issues = await themeCodeIssues(tokens);
  const first = issues[0];
  if (first) throw createError({ statusCode: 400, statusMessage: `Fix the theme's code first. ${first.file}, line ${first.line}: ${first.message}`, data: { issues } });
}

/** Publish the draft as the next version and make it the one reports use, apart from the engagements in `keep`: they stay on the one before. */
export async function publishThemeVersion(themeId: string, note: string, userId: string | null, keep: string[] = []) {
  return prisma.$transaction(async (tx) => {
    const theme = await tx.theme.findUniqueOrThrow({ where: { id: themeId } });
    const last = await tx.themeVersion.findFirst({ where: { themeId }, orderBy: { number: "desc" }, select: { number: true } });
    const v = await tx.themeVersion.create({
      data: { themeId, number: (last?.number ?? 0) + 1, tokens: parseThemeTokens(theme.draft) as object, note: note.slice(0, 300), createdById: userId, origin: publishedOrigin(theme.origin) },
    });
    if (keep.length) await tx.engagement.updateMany({ where: { id: { in: keep } }, data: { themeVersionId: theme.latestVersionId } });
    await tx.theme.update({ where: { id: themeId }, data: { latestVersionId: v.id } });
    return v;
  });
}

export function sameTokens(a: unknown, b: unknown): boolean {
  return JSON.stringify(parseThemeTokens(a)) === JSON.stringify(parseThemeTokens(b));
}

/** `all`: the themes there are to have, when more than one is looked up. */
export async function themeSummary(id: string, reader: SessionUser, all?: KnownTheme[]) {
  const t = await prisma.theme.findUniqueOrThrow({
    where: { id },
    include: {
      latestVersion: { select: { number: true, createdAt: true, tokens: true } },
      _count: { select: { engagements: { where: wall(reader) } } },
    },
  });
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
    engagements: t._count.engagements,
    ...(await originSummary(t.origin, draft, all)),
    primary: draft.colors.primary,
    coverLayout: draft.cover.layout,
    usesCode: !!draft.code,
  };
}

export async function requireThemes(event: H3Event) {
  return requirePermission(event, "themes.manage");
}
