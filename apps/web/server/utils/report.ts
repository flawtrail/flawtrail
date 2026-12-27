import { composeReport, parseThemeTokens, walk, type DocNode, type ReportData, type ThemeTokens } from "@flawtrail/core";
import { loadReportSource, type Prisma, type ThemeChoice } from "@flawtrail/db";

// The report of an engagement: theme, data and composed document, shared by
// the live preview, the print page (PDF) and delivery.

/** The tokens a report renders with: the version it stays on, or else its theme's latest published one (the draft before the first). */
export async function themeTokensFor({ themeId, themeVersionId }: ThemeChoice): Promise<{ tokens: ThemeTokens; themeVersionId: string | null }> {
  const kept = themeVersionId ? await prisma.themeVersion.findUnique({ where: { id: themeVersionId }, select: { id: true, tokens: true } }) : null;
  if (kept) return { tokens: parseThemeTokens(kept.tokens), themeVersionId: kept.id };
  const theme =
    (themeId ? await prisma.theme.findUnique({ where: { id: themeId }, include: { latestVersion: true } }) : null) ??
    (await prisma.theme.findFirst({ where: { isDefault: true, archived: false }, include: { latestVersion: true } }));
  if (theme?.latestVersion) return { tokens: parseThemeTokens(theme.latestVersion.tokens), themeVersionId: theme.latestVersion.id };
  if (theme) return { tokens: parseThemeTokens(theme.draft), themeVersionId: null };
  const org = await orgSettings();
  const tokens = parseThemeTokens({});
  tokens.identity.companyName = org.orgName;
  return { tokens, themeVersionId: null };
}

/** `db`: the transaction that delivers it, to see what that changed. */
export async function liveReport(engagementId: string, opts: { drafts?: boolean; final?: boolean; db?: Prisma.TransactionClient } = {}) {
  if (!opts.db) await collabRooms.flush(`report:${engagementId}`);
  const src = await loadReportSource(opts.db ?? prisma, engagementId, { includeUnapproved: opts.drafts, final: opts.final });
  if (!src) notFound("That engagement");
  const { tokens, themeVersionId } = await themeTokensFor(src.theme);
  return { ...src, content: composeReport(src.sections, src.data) as DocNode, tokens, themeVersionId };
}

/**
 * How large the screenshots in a report are, by their id, so that its pages can be laid out
 * before they are there. Not the photos: a camera can write in one that it is to be turned.
 */
export async function pictureSizes(data: ReportData): Promise<Record<string, [width: number, height: number]>> {
  const ids = data.findings.flatMap((f) => f.evidence.flatMap((e) => (e.kind === "image" && e.assetId ? [e.assetId] : [])));
  if (!ids.length) return {};
  const rows = await prisma.asset.findMany({ where: { id: { in: ids }, mime: { in: ["image/png", "image/gif"] } }, select: { id: true, width: true, height: true } });
  return Object.fromEntries(rows.flatMap((a) => (a.width && a.height ? [[a.id, [a.width, a.height]]] : [])));
}

export async function renderingLibrary() {
  const [components, fields] = await Promise.all([
    prisma.componentDefinition.findMany({ select: { name: true, label: true, description: true, icon: true, inline: true, template: true, css: true, args: true } }),
    prisma.fieldDefinition.findMany({ where: { entity: "engagement" }, orderBy: { order: "asc" } }),
  ]);
  return { components, fields };
}

export type LibraryComponent = Awaited<ReturnType<typeof renderingLibrary>>["components"][number];

/**
 * The custom components a report uses, to keep with a delivered version: a
 * component someone edits or a plugin updates later must not change what was
 * delivered. Components can hold others, so what those use comes along.
 */
export async function componentsOf(report: { content: DocNode; data: unknown }): Promise<LibraryComponent[]> {
  const { components } = await renderingLibrary();
  const byName = new Map(components.map((c) => [c.name, c]));
  const used = new Map<string, LibraryComponent>();
  const add = (name: string) => {
    const c = byName.get(name);
    if (!c || used.has(name)) return;
    used.set(name, c);
    for (const other of byName.keys()) if (c.template.includes(`<${other}`)) add(other);
  };
  // The findings' texts are in the data, as documents of their own.
  walk({ type: "doc", content: [report.content] }, (n) => void (n.attrs?.name && add(String(n.attrs.name))));
  const text = JSON.stringify(report.data);
  for (const name of byName.keys()) if (text.includes(`"name":"${name}"`)) add(name);
  return [...used.values()];
}

/** The library with a delivered version's own components in place of today's. */
export function pinComponents(current: LibraryComponent[], kept: LibraryComponent[]): LibraryComponent[] {
  const names = new Set(kept.map((c) => c.name));
  return [...current.filter((c) => !names.has(c.name)), ...kept];
}

export async function reportVersions(engagementId: string) {
  const rows = await prisma.reportVersion.findMany({ where: { engagementId }, orderBy: { number: "asc" }, include: { createdBy: { select: { name: true } } } });
  return rows.map((v) => ({ number: v.number, name: v.versionLabel, date: v.createdAt.toISOString(), author: v.createdBy?.name ?? "", kind: v.kind, note: v.note }));
}
