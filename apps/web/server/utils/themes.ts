import { BUILTIN_COMPONENT_NAMES, THEME_PRESETS, parseThemeTokens, safeParseThemeTokens, type ThemeTokens } from "@flawtrail/core";
import { checkThemeCode, type ThemeIssue } from "@flawtrail/renderer/custom";
import type { H3Event } from "h3";
import type { SessionUser } from "./auth";

// Report themes: a mutable draft plus immutable published versions. Report
// previews render with the latest published version; delivering a report
// pins the version it was delivered with, so later theme changes never alter
// what was delivered.

export async function getTheme(id: string) {
  const t = await prisma.theme.findUnique({ where: { id }, include: { latestVersion: true } });
  if (!t) notFound("That theme");
  return t;
}

export function validTokens(input: unknown): ThemeTokens {
  const r = safeParseThemeTokens(input);
  if (!r.success) {
    const first = r.error.issues[0];
    throw createError({ statusCode: 400, statusMessage: `Theme isn't valid: ${first ? `${first.path.join(".")} ${first.message}` : "unknown problem"}` });
  }
  return r.data;
}

export function presetTokens(key: string | null | undefined, companyName: string): ThemeTokens {
  const preset = THEME_PRESETS.find((p) => p.key === key) ?? THEME_PRESETS[0]!;
  const t = parseThemeTokens(preset.tokens);
  t.identity.companyName = companyName;
  return t;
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

/** Publish the draft as the next version and make it the one reports use. */
export async function publishThemeVersion(themeId: string, note: string, userId: string | null) {
  return prisma.$transaction(async (tx) => {
    const theme = await tx.theme.findUniqueOrThrow({ where: { id: themeId } });
    const last = await tx.themeVersion.findFirst({ where: { themeId }, orderBy: { number: "desc" }, select: { number: true } });
    const v = await tx.themeVersion.create({
      data: { themeId, number: (last?.number ?? 0) + 1, tokens: parseThemeTokens(theme.draft) as object, note: note.slice(0, 300), createdById: userId, origin: settledOrigin(theme.origin) },
    });
    await tx.theme.update({ where: { id: themeId }, data: { latestVersionId: v.id } });
    return v;
  });
}

export function sameTokens(a: unknown, b: unknown): boolean {
  return JSON.stringify(parseThemeTokens(a)) === JSON.stringify(parseThemeTokens(b));
}

export async function themeSummary(id: string, reader: SessionUser) {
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
    ...(await originSummary(t.origin, draft)),
    primary: draft.colors.primary,
    coverLayout: draft.cover.layout,
    usesCode: !!draft.code,
  };
}

export async function requireThemes(event: H3Event) {
  return requirePermission(event, "themes.manage");
}
