import {
  BUILTIN_COMPONENT_NAMES, DEMO_ASSETS, demoAsset, findMentions, mergeTheme, moveThemeAssets, openTodo, ownFields, parseThemeTokens, prepareForSharing, sameValues, settledOrigin, settleTheme, themeAssetIds, themeChanges, themeCodeFiles, themeOrigin, themeValueLabel,
  isBuiltinFontName, themeExportSchema, type CustomComponentInput, type Mention, type ThemeExport, type ThemeForSharing, type ThemeOrigin, type ThemeTokens,
} from "@flawtrail/core";
import { type AssetKind, type JsonValue, addAll, and, count, there } from "@flawtrail/db";
import { compareVersions, needsWords } from "@flawtrail/plugin-kit";
import { hashOf } from "@flawtrail/plugin-kit/package";
import { THEME_FORMAT, assetType, writeTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { checkSharedTheme, checkThemeCode, renameComponents, renameThemeComponents, usedComponents, type CheckedTheme } from "@flawtrail/renderer/custom";
import type { SessionUser } from "./auth";
import { catalogInUse } from "./plugins/catalog";
import { flawtrailVersion } from "./plugins/version";
import { canBeHad, knownThemes, openTheme, themeFile, versionsFor, type KnownTheme } from "./theme-sources";

// Report themes that weren't made here: added, updated without losing what was
// changed here, and ours shared with others. Where they come from is in
// theme-sources.ts. A theme can't run anything: its templates are interpreted
// and its assets are only drawn. So how far one is trusted is shown, but
// nothing is refused for it.

const http = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300), data });

const json = (v: unknown) => v as JsonValue;
const originOf = (v: unknown) => (v ?? null) as ThemeOrigin | null;
/** The origin of a theme once it is published, as it is stored. */
export function publishedOrigin(v: unknown): JsonValue | undefined {
  const o = originOf(v);
  return o ? json(settledOrigin(o)) : undefined;
}

export function withoutTodo(v: unknown): JsonValue | undefined {
  const o = originOf(v);
  return o ? json({ ...o, todo: [] }) : undefined;
}

/** What someone can add: each theme in its newest version. */
export async function themeOffers() {
  const here = await db.Theme.where((t) => t.origin.isNotNull()).orderBy((t) => t.createdAt.asc()).select("id", "name", "origin", "archived").all();
  return (await knownThemes()).flatMap(({ versions, ...t }) => {
    const v = versions.find(canBeHad) ?? versions.find((x) => x.source === "catalog" && !x.withdrawn);
    if (!v) return [];
    const hashes = new Set(versions.map((x) => x.sha256));
    const from = here.filter((x) => hashes.has(originOf(x.origin)!.sha256));
    const names = (archived: boolean) => from.filter((x) => x.archived === archived).map((x) => ({ id: x.id, name: x.name }));
    return {
      ...t, version: v.version, sha256: v.sha256, trust: v.trust, published: v.published, notes: v.notes, size: v.size,
      refused: canBeHad(v) ? "" : v.needs ? needsWords(v.needs) : "The list is out of date.",
      installed: names(false),
      archived: names(true),
    };
  });
}

/** Where a theme is from and what there is to do about that. `all`: the themes there are, when more than one is looked up. */
export async function originSummary(raw: unknown, draft: ThemeTokens, all?: KnownTheme[]) {
  const o = originOf(raw);
  if (!o) return { origin: null, update: null, later: null, withdrawn: "", todo: [], undoable: false, kept: [] };
  const l = versionsFor(o, all ?? (await knownThemes()));
  return {
    origin: { id: o.id, name: o.name, version: o.version, trust: l?.now.trust ?? o.trust, publisher: o.publisher, license: o.license, url: o.url },
    update: l?.next ? { version: l.next.version, sha256: l.next.sha256 } : null,
    /** A newer version still, which waits for a newer Flawtrail. */
    later: l?.later ? { version: l.later.version, needs: l.later.needs } : null,
    withdrawn: l?.now.withdrawn ?? "",
    todo: openTodo(draft, o.todo, parseThemeTokens(o.base)).map((p) => themeValueLabel(p, draft.code)),
    undoable: !!o.previous,
    kept: o.previous?.kept ?? [],
  };
}

/** A theme as the browser draws it, before anything of it is stored here. `key` keeps its components apart from other themes' on the same page. */
export function themePreview(file: SharedTheme, key: string) {
  const checked = requireWorking(file);
  const names = new Map(checked.components.map((c, i) => [c.name, `t${key.slice(0, 12)}-${i}`]));
  const tokens = withComponents(checked.tokens, names);
  return {
    tokens,
    components: checked.components.map((c) => ({ ...c, name: names.get(c.name)!, template: renameComponents(c.template, names) })),
    includes: checked.components.map((c) => c.label),
    assets: Object.fromEntries(file.assets.map((a) => [a.id, `data:${assetType(Buffer.from(a.data.slice(0, 1024), "base64"))};base64,${a.data}`])),
    fonts: fontLicenses(file, tokens),
  };
}
const fontLicenses = (file: SharedTheme, tokens: ThemeTokens) =>
  tokens.fonts.custom.map((f) => ({ family: f.family, license: file.assets.find((a) => a.id === f.assetId)?.license ?? "" })).filter((f, i, all) => all.findIndex((x) => x.family === f.family) === i);

function requireWorking(file: SharedTheme): CheckedTheme {
  const r = checkSharedTheme(file);
  if (!r.ok) throw http(400, `This theme doesn't work with this version of ${useRuntimeConfig().public.appName}. ${r.problems[0]}`, { problems: r.problems });
  return r.theme;
}

// ── Putting one in ──

const asInput = (c: { name: string; label: string; description: string; icon: string; inline: boolean; template: string; css: string; args: unknown; enabled: boolean }) =>
  ({ name: c.name, label: c.label, description: c.description, icon: c.icon, inline: c.inline, template: c.template, css: c.css, args: c.args, enabled: c.enabled }) as CustomComponentInput;
const library = () => db.ComponentDefinition.orderBy((c) => c.name.asc()).all();

/** The components a theme uses, as they go into its file. */
export async function themeComponents(tokens: ThemeTokens): Promise<CustomComponentInput[]> {
  const all = await library();
  const used = new Set(usedComponents(tokens.code, all));
  return all.filter((c) => used.has(c.name)).map(asInput);
}

/** The logos, pictures and fonts of a theme. Its draft can name any file, so what belongs to an engagement or a finding isn't among them. */
export const storedThemeAssets = (t: ThemeTokens) =>
  db.Asset.where((a) => and(a.id.in(themeAssetIds(t)), a.kind.in(["logo", "image", "font"]), a.engagementId.isNull())).all();

/** A theme as one file, with every logo, picture and font in it. */
export async function themeExportOf(t: { name: string; description: string; draft: unknown }): Promise<ThemeExport> {
  const tokens = parseThemeTokens(t.draft);
  const assets = await storedThemeAssets(tokens);
  return {
    format: "flawtrail-theme",
    formatVersion: 1,
    name: t.name,
    description: t.description,
    exportedAt: new Date().toISOString(),
    tokens,
    components: await themeComponents(tokens),
    assets: await Promise.all(assets.map(async (a) => ({ id: a.id, name: a.originalName, mime: a.mime, data: (await readAsset(a.path)).toString("base64") }))),
  };
}

/** What a component does. What it is called and whether it is turned on is up to whoever manages the library. */
const what = ({ template, css, args, inline }: CustomComponentInput) => ({ template, css, args, inline });
/** Whether the library has this component, exactly the same. */
export async function librarySame(c: CustomComponentInput): Promise<boolean> {
  const here = await db.ComponentDefinition.first({ name: c.name });
  return !!here && sameValues(what(asInput(here)), what(c));
}

/**
 * Adds a theme's components. One that is here already, exactly the same, is
 * used as it is. One that differs never replaces it, since reports may use it:
 * the theme's own then gets another name. Returns the names to use.
 */
async function placeComponents(user: SessionUser, components: CustomComponentInput[]): Promise<{ names: Map<string, string>; added: string[] }> {
  const here = new Map((await library()).map((c) => [c.name, c]));
  const names = new Map<string, string>();
  const added: CustomComponentInput[] = [];
  const place = (c: CustomComponentInput, inside: string[]) => {
    if (names.has(c.name) || inside.includes(c.name)) return;
    for (const name of usedComponents({ templates: { it: c.template } } as never, components)) place(components.find((x) => x.name === name)!, [...inside, c.name]);
    const mine = { ...c, template: renameComponents(c.template, names) };
    for (let n = 1; ; n++) {
      const name = n === 1 ? c.name : `${c.name.slice(0, 38)}-${n}`;
      const other = here.get(name);
      if (other && !(!other.pluginId && sameValues(what(asInput(other)), what(mine)))) continue;
      names.set(c.name, name);
      if (!other) {
        const row = { ...mine, name };
        added.push(row);
        here.set(name, { ...row, pluginId: null } as never);
      }
      return;
    }
  };
  for (const c of components) place(c, []);
  if (added.length) {
    if (!can(user, "components.manage")) throw http(403, "This theme includes components, and your role can't add those. Ask an administrator.");
    await addAll(db, "ComponentDefinition", added.map((c) => ({ ...c, args: json(c.args), createdById: user.id })));
  }
  return { names, added: added.map((c) => c.name) };
}

const withComponents = (t: ThemeTokens, names: ReadonlyMap<string, string>): ThemeTokens =>
  t.code && [...names].some(([a, b]) => a !== b) ? { ...t, code: renameThemeComponents(t.code, names) } : t;

/** Stores the pictures and fonts a theme uses, and points it at them. `here`: the ones that are stored already, by what the theme calls them. */
export async function placeAssets(tokens: ThemeTokens, assets: { id: string; name: string; data: string }[], userId: string, here: ReadonlyMap<string, string> = new Map()): Promise<ThemeTokens> {
  const used = new Set(themeAssetIds(tokens));
  const fonts = new Set(tokens.fonts.custom.map((f) => f.assetId));
  const logos = new Set([tokens.identity.logo?.assetId, tokens.identity.logoInverse?.assetId]);
  const to = new Map(here);
  for (const a of assets) {
    if (!used.has(a.id)) continue;
    const kind: AssetKind = fonts.has(a.id) ? "font" : logos.has(a.id) ? "logo" : "image";
    to.set(a.id, (await storeAsset(Buffer.from(a.data, "base64"), { kind, originalName: a.name, userId })).id);
  }
  return moveThemeAssets(tokens, to);
}

/** Components first, so a theme is never here without them. */
export async function placeTheme(user: SessionUser, theme: CheckedTheme, assets: SharedTheme["assets"]): Promise<{ tokens: ThemeTokens; components: string[] }> {
  const { names, added } = await placeComponents(user, theme.components);
  return { tokens: withComponents(await placeAssets(theme.tokens, assets, user.id), names), components: added };
}

type From = Pick<ThemeOrigin, "source" | "sha256" | "trust">;
async function bringIn(user: SessionUser, file: SharedTheme, from: From, own: Parameters<typeof settleTheme>[2]) {
  const checked = requireWorking(file);
  const settled = settleTheme(checked.tokens, file.demo, own);
  const { tokens, components } = await placeTheme(user, { ...checked, tokens: { ...settled.tokens, identity: { ...settled.tokens.identity, logo: null, logoInverse: null } } }, file.assets);
  // The organisation's logos are here already.
  tokens.identity = settled.tokens.identity;
  return { tokens, components, origin: themeOrigin(file, from, { fonts: checked.tokens.fonts.custom, base: tokens, todo: settled.todo }) };
}

/** A new theme here from a shared one, published so reports can use it. `as`: what somebody here calls it. */
export async function installTheme(user: SessionUser, file: SharedTheme, from: From, as?: { name: string; description: string }) {
  const org = await orgSettings();
  const ref = (id: string | null) => (id ? { assetId: id } : null);
  const { tokens, components, origin } = await bringIn(user, file, from, { companyName: org.orgName, logo: ref(org.logoId), logoInverse: ref(org.logoDarkId) });
  const taken = new Set((await db.Theme.where({ archived: false }).select("name").all()).map((t) => t.name));
  let name = as?.name ?? file.name;
  if (!as) for (let n = 2; taken.has(name); n++) name = `${file.name} (${n})`;
  const theme = await db.Theme.create({ name, description: as ? as.description : file.description, draft: json(tokens), origin: json(origin), isDefault: (await count(db.Theme.where({ archived: false }))) === 0, createdById: user.id });
  await publishThemeVersion(theme.id, `${file.name} ${file.version} by ${file.publisher}`, user.id);
  return { theme, components };
}

// ── A theme from a file ──

export type ThemeUpload = { shared: SharedTheme; from: From } | { exported: ThemeExport; theme: CheckedTheme };

/** The theme in a file that somebody chose: one made for sharing, or one exported from here or another installation, as it was. */
export function readThemeUpload(raw: unknown): ThemeUpload {
  let sent = raw;
  try {
    if (typeof raw === "string") sent = JSON.parse(raw);
  } catch {
    throw http(400, "That isn't a theme file.");
  }
  if ((sent as { format?: unknown } | null)?.format === THEME_FORMAT) {
    const { theme: shared } = openTheme(JSON.stringify(sent), flawtrailVersion());
    // Written again it is the same file, so it is recognised when it is on the list.
    return { shared, from: { source: "file", sha256: hashOf(writeTheme(shared)), trust: "private" } };
  }
  const parsed = themeExportSchema.safeParse(sent);
  if (!parsed.success) throw http(400, "That isn't a theme file.");
  const exported = parsed.data;
  const checked = checkSharedTheme({ tokens: {}, components: exported.components, assets: [] });
  if (!checked.ok) throw http(400, checked.problems[0]!);
  const tokens = validTokens(exported.tokens);
  const taken = tokens.fonts.custom.find((f) => isBuiltinFontName(f.family));
  if (taken) throw http(400, `The font "${taken.family}" in this theme is already built in.`);
  return { exported, theme: { tokens, components: checked.theme.components } };
}

// ── Taking a new version ──

type Row = { id: string; draft: unknown; origin: unknown; agentChange?: unknown; latestVersion?: { tokens: unknown } | null };

/** What a new version is about, and what stays because it was changed here. */
export async function aboutUpdate(t: Row) {
  const origin = originOf(t.origin);
  const l = origin && versionsFor(origin, await knownThemes());
  if (!origin || !l?.next) throw http(404, "There is no newer version of this theme.");
  const { next } = l;
  const mine = parseThemeTokens(t.draft);
  return {
    from: origin.version,
    to: next.version,
    sha256: next.sha256,
    trust: next.trust,
    notes: l.theme.versions.filter((v) => !v.withdrawn && v.notes && compareVersions(v.version, origin.version) > 0 && compareVersions(v.version, next.version) <= 0).map((v) => ({ version: v.version, notes: v.notes })),
    changed: labels(themeChanges(parseThemeTokens(origin.base), mine), mine),
  };
}
const labels = (paths: string[], t: ThemeTokens) => [...new Set(paths.filter((p) => !p.startsWith("identity.")).map((p) => themeValueLabel(p, t.code)))];

/**
 * Puts a new version into the draft. Everything changed here stays as it is,
 * and reports see nothing of it until someone publishes. `nothingNew`: this
 * organisation changed all that is new in it, so there is nothing to publish.
 */
export async function updateTheme(user: SessionUser, t: Row, sha256: string): Promise<Updated> {
  const about = await aboutUpdate(t);
  if (about.sha256 !== sha256) throw http(409, "There is a newer version. Review it again.");
  const { theme: file, version } = await themeFile(sha256);
  return takeVersion(user, t, file, { source: version.source, sha256, trust: version.trust });
}

export interface Updated {
  version: string;
  kept: string[];
  nothingNew: boolean;
  /** The draft is as it was: all of the file is in it. */
  same: boolean;
}

/**
 * The version of a theme that is in this file, put into the draft. A theme that
 * was made here has nothing to compare it with: then the file replaces all but
 * what every organisation fills in itself.
 */
export async function takeVersion(user: SessionUser, t: Row, file: SharedTheme, from: From): Promise<Updated> {
  // Both together would be neither to look at nor to undo.
  if (t.agentChange) throw sayError(409, "theme.agentFirst");
  const old = originOf(t.origin);
  const started = (mine: ThemeTokens) => (old ? parseThemeTokens(old.base) : settleTheme(mine, file.demo, mine.identity).tokens);
  const { tokens: next, origin } = await bringIn(user, file, from, started(parseThemeTokens(t.draft)).identity);
  const names = [...BUILTIN_COMPONENT_NAMES, ...(await library()).map((c) => c.name)];
  let done!: Updated;
  await changeTheme(t.id, (now) => {
    if (now.agentChange) throw sayError(409, "theme.agentFirst");
    if (!sameValues(now.origin, t.origin)) throw sayError(409, "changed.theme", undefined, { code: "changed" });
    const mine = parseThemeTokens(now.draft);
    let { tokens, kept } = mergeTheme(started(mine), next, mine);
    // Files changed on both sides don't always fit together. Then the code stays as people here wrote it.
    if (mine.code && !sameValues(tokens.code, mine.code) && !sameValues(tokens.code, next.code) && checkThemeCode(tokens, names).length) {
      tokens = { ...tokens, code: mine.code };
      kept = ["code", ...kept.filter((k) => !k.startsWith("code"))];
    }
    const same = sameValues(tokens, mine);
    const asked = old?.asked ?? [];
    const { previous, ...before } = old ?? {};
    const saved: ThemeOrigin = {
      ...origin,
      todo: [...(old?.todo ?? []), ...origin.todo.filter((p) => !asked.includes(p))],
      asked: [...new Set([...asked, ...origin.asked])],
      previous: same ? previous : { draft: now.draft, origin: old && (before as Omit<ThemeOrigin, "previous">), kept: labels(kept, tokens) },
    };
    const nothingNew = !!t.latestVersion && sameTokens(tokens, t.latestVersion.tokens);
    done = { version: file.version, kept: labels(kept, tokens), nothingNew, same };
    return { draft: json(tokens), origin: nothingNew ? publishedOrigin(saved) : json(saved) };
  });
  return done;
}

/** An exported theme in place of a draft. */
export async function replaceDraft(user: SessionUser, t: Row, file: ThemeExport, theme: CheckedTheme): Promise<{ same: boolean }> {
  const { tokens } = await placeTheme(user, theme, file.assets);
  let same = false;
  await changeTheme(t.id, (now) => {
    same = sameTokens(tokens, now.draft);
    return same ? {} : { draft: json(tokens), agentChange: null };
  });
  return { same };
}

/** The draft from before the update. */
export async function undoUpdate(t: Row): Promise<void> {
  const previous = originOf(t.origin)?.previous;
  if (!previous) throw http(409, "There is no update to undo.");
  there(await db.Theme.where({ id: t.id }).updateFirst({ draft: json(previous.draft), origin: json(previous.origin), agentChange: null }));
}

// ── Sharing one of ours ──

/** An id for a theme, from its name. */
export const themeSlug = (name: string): string => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

export interface ShareDetails {
  id: string;
  name: string;
  version: string;
  description: string;
  publisher: string;
  license: string;
  source: string;
  fonts: Record<string, string>;
  pictures: string[];
}

/** Everything the form needs: what it said last time, and what somebody has to decide. */
export async function shareForm(t: { id: string; name: string; description: string; draft: unknown; shared: unknown; origin: unknown }) {
  const tokens = parseThemeTokens(t.draft);
  // Only the licences of its fonts when it was never shared: they can come along with its files.
  const said = t.shared as (Partial<ShareDetails> & { hash?: string }) | null;
  const last = said?.version ? (said as ShareDetails & { hash?: string }) : null;
  const slug = themeSlug(t.name);
  const origin = originOf(t.origin);
  const { orgName } = await orgSettings();
  /** A theme is often called after the company it was made for, and that name would go along. */
  const ours = (s: string) => findMentions({ it: s }, [tokens.identity.companyName, orgName]).length > 0;
  const namedAfterUs = !last && ours(t.name);
  const [major, minor, patch] = (last?.version ?? "1.0.0").split(/[.-]/).map(Number) as [number, number, number];
  const pictures = [
    ...(tokens.cover.image ? [{ path: "cover.image", label: "Cover image", assetId: tokens.cover.image.assetId }] : []),
    ...ownFields(tokens.code).filter((f) => f.type === "image" && tokens.settings[f.key]).map((f) => ({ path: `settings.${f.key}`, label: f.label, assetId: String(tokens.settings[f.key]) })),
  ];
  const { hash: _, ...details } = said ?? {};
  return {
    details: { id: namedAfterUs ? "" : slug === origin?.id ? `${slug.slice(0, 38)}-2` : slug, name: namedAfterUs ? "" : t.name.slice(0, 60), description: ours(t.description) ? "" : t.description.slice(0, 300), publisher: "", license: "MIT", source: "", pictures: [], ...details, fonts: { ...origin?.fonts, ...details.fonts }, version: last ? `${major}.${minor}.${patch + 1}` : "1.0.0" } as ShareDetails,
    before: last?.version ?? null,
    namedAfterUs,
    fonts: [...new Set(tokens.fonts.custom.map((f) => f.family))],
    pictures,
    components: (await themeComponents(tokens)).map((c) => c.label),
    /** Someone else's work: their licence decides. */
    madeBy: origin && { publisher: origin.publisher, license: origin.license, name: origin.name },
    upload: await uploadAddress(),
  };
}

/** Where to hand a theme in, when the list is kept on GitHub: its page for adding a file, which makes a pull request. */
export async function uploadAddress(): Promise<string | null> {
  const m = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/(?:refs\/heads\/)?([\w.-]+)\//.exec((await catalogInUse())?.url ?? "");
  return m ? `https://github.com/${m[1]}/${m[2]}/upload/${m[3]}/themes` : null;
}

export async function shareTheme(t: { id: string; draft: unknown; origin: unknown }, d: ShareDetails): Promise<{ text: string; sha256: string; file: SharedTheme; changes: ThemeForSharing["changes"]; mentions: Mention[] }> {
  const origin = originOf(t.origin);
  if (origin?.id === d.id && origin.publisher !== d.publisher) throw http(400, `"${d.id}" belongs to ${origin.publisher}. Choose another ID.`);
  const tokens = parseThemeTokens(t.draft);
  const { orgName } = await orgSettings();
  const names = [tokens.identity.companyName, orgName];
  const ready = prepareForSharing(tokens, { names, fonts: d.fonts, pictures: d.pictures });
  const components = await themeComponents(ready.tokens);

  const to = new Map<string, string>();
  const assets: SharedTheme["assets"] = [];
  const drawings: Record<string, string> = {};
  const stored = new Map((await storedThemeAssets(ready.tokens)).map((a) => [a.id, a]));
  const demos: string[] = Object.values(DEMO_ASSETS);
  for (const id of themeAssetIds(ready.tokens)) {
    const drawn = demos.includes(id) ? demoAsset(id, ready.tokens) : null;
    const row = stored.get(id);
    if (!drawn && !row) continue;
    const font = ready.tokens.fonts.custom.find((f) => f.assetId === id);
    // The name of a file can give a company away as well.
    const as = drawn ? id : `${font ? "font" : "picture"}-${assets.length + 1}`;
    const bytes = drawn ? Buffer.from(drawn) : withoutMetadata(await readAsset(row!.path));
    if (row?.mime === "image/svg+xml") drawings[`${as}.svg`] = bytes.toString("utf8").slice(0, 1024 * 1024);
    to.set(id, as);
    assets.push({ id: as, name: font ? `${font.family} ${font.weight}${font.style === "italic" ? " italic" : ""}` : as, data: bytes.toString("base64"), ...(font && { license: d.fonts[font.family] }) });
  }
  const text = writeTheme({ id: d.id, name: d.name, version: d.version, description: d.description, publisher: d.publisher, license: d.license, ...(d.source && { source: d.source }), minFlawtrail: origin?.minFlawtrail, tokens: moveThemeAssets(ready.tokens, to), demo: ready.demo, components, assets });
  const { theme: file, hash } = openTheme(text);
  requireWorking(file);
  const code = Object.fromEntries(components.flatMap((c) => [[`${c.name} (component)`, [c.label, c.description, c.template].join("\n")], [`${c.name} (component), CSS`, c.css], [`${c.name} (component), properties`, JSON.stringify(c.args, null, 1)]]));
  return { text, sha256: hash, file, changes: ready.changes, mentions: findMentions({ "Its name": d.name, "Description": d.description, ...themeCodeFiles(ready.tokens.code), ...code, ...drawings }, names) };
}
