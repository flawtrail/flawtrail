import { composeReport, parseThemeTokens, walk, type DocNode, type ReportData, type ThemeTokens } from "@flawtrail/core";
import { always, loadReportSource, type ThemeChoice, and, type Db } from "@flawtrail/db";
import { usedComponents } from "@flawtrail/renderer/custom";

// The report of an engagement: theme, data and composed document, shared by
// the live preview, the print page (PDF) and delivery.

export interface ReportTheme {
  tokens: ThemeTokens;
  themeVersionId: string | null;
  /** What the theme is called; empty when there is none. */
  name: string;
}

/** The theme a report renders with: the version it stays on, or else its theme's latest published one (the draft before the first). */
export async function themeTokensFor({ themeId, themeVersionId }: ThemeChoice): Promise<ReportTheme> {
  const kept = themeVersionId ? await db.ThemeVersion.where({ id: themeVersionId }).select("id", "tokens").include("theme", (t) => always(t.select("name"))).first() : null;
  if (kept) return { tokens: parseThemeTokens(kept.tokens), themeVersionId: kept.id, name: kept.theme.name };
  const theme =
    (themeId ? await db.Theme.where({ id: themeId }).include("latestVersion").first() : null) ??
    (await db.Theme.where({ isDefault: true, archived: false }).include("latestVersion").first());
  if (theme?.latestVersion) return { tokens: parseThemeTokens(theme.latestVersion.tokens), themeVersionId: theme.latestVersion.id, name: theme.name };
  if (theme) return { tokens: parseThemeTokens(theme.draft), themeVersionId: null, name: theme.name };
  const org = await orgSettings();
  const tokens = parseThemeTokens({});
  tokens.identity.companyName = org.orgName;
  return { tokens, themeVersionId: null, name: "" };
}

/** `db`: the transaction that delivers it, to see what that changed. */
export async function liveReport(engagementId: string, opts: { drafts?: boolean; final?: boolean; db?: Db } = {}) {
  if (!opts.db) await collabRooms.flush(`report:${engagementId}`);
  const src = await loadReportSource(opts.db ?? db, engagementId, { includeUnapproved: opts.drafts, final: opts.final });
  if (!src) notFound("That engagement");
  const { tokens, themeVersionId, name } = await themeTokensFor(src.theme);
  return { ...src, content: composeReport(src.sections, src.data) as DocNode, tokens, themeVersionId, themeName: name };
}

/**
 * How large the screenshots in a report are, by their id, so that its pages can be laid out
 * before they are there. Not the photos: a camera can write in one that it is to be turned.
 */
export async function pictureSizes(data: ReportData): Promise<Record<string, [width: number, height: number]>> {
  const ids = data.findings.flatMap((f) => f.evidence.flatMap((e) => (e.kind === "image" && e.assetId ? [e.assetId] : [])));
  if (!ids.length) return {};
  const rows = await db.Asset.where((a) => and(a.id.in(ids), a.mime.in(["image/png", "image/gif"]))).select("id", "width", "height").all();
  return Object.fromEntries(rows.flatMap((a) => (a.width && a.height ? [[a.id, [a.width, a.height]]] : [])));
}

export async function renderingLibrary() {
  const [components, fields] = await Promise.all([
    db.ComponentDefinition.select("name", "label", "description", "icon", "inline", "template", "css", "args").all(),
    db.FieldDefinition.where({ entity: "engagement" }).orderBy((f) => f.order.asc()).all(),
  ]);
  return { components, fields };
}

export type LibraryComponent = Awaited<ReturnType<typeof renderingLibrary>>["components"][number];

/**
 * The custom components a report uses, to keep with a delivered version: a
 * component someone edits or a plugin updates later must not change what was
 * delivered. Components can hold others, so what those use comes along, and
 * so does what the code of its theme uses.
 */
export async function componentsOf(report: { content: DocNode; data: unknown; tokens?: ThemeTokens }): Promise<LibraryComponent[]> {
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
  for (const name of usedComponents(report.tokens?.code ?? null, components)) add(name);
  return [...used.values()];
}

/** The library with a delivered version's own components in place of today's. */
export function pinComponents(current: LibraryComponent[], kept: LibraryComponent[]): LibraryComponent[] {
  const names = new Set(kept.map((c) => c.name));
  return [...current.filter((c) => !names.has(c.name)), ...kept];
}

export async function reportVersions(engagementId: string) {
  const rows = await db.ReportVersion.where({ engagementId }).orderBy((r) => r.number.asc()).include("createdBy", (u) => u.select("name")).all();
  return rows.map((v) => ({ number: v.number, name: v.versionLabel, date: v.createdAt.toISOString(), author: v.createdBy?.name ?? "", kind: v.kind, note: v.note }));
}
