import {
  BUILTIN_COMPONENT_NAMES, DEMO_ASSETS, demoAsset, findMentions, mergeTheme, moveThemeAssets, openTodo, ownFields, parseThemeTokens, prepareForSharing, sameValues, settleTheme, themeAssetIds, themeChanges, themeCodeFiles, themeValueLabel,
  type CustomComponentInput, type Mention, type ThemeForSharing, type ThemeTokens,
} from "@flawtrail/core";
import { OutboundError, type AssetKind, type Prisma } from "@flawtrail/db";
import { compareVersions } from "@flawtrail/plugin-kit";
import { isExpired, type Catalog, type InstalledTrust } from "@flawtrail/plugin-kit/catalog";
import { PackageError, hashOf } from "@flawtrail/plugin-kit/package";
import { MAX_THEME_BYTES, assetType, readTheme, writeTheme, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { checkSharedTheme, checkThemeCode, renameComponents, usedComponents, type CheckedTheme } from "@flawtrail/renderer/custom";
import type { SessionUser } from "./auth";
import { catalogInUse, currentCatalog, fetchListed } from "./plugins/catalog";

// Report themes from other organisations, and ours for them. They are on the
// same signed list as plugins (utils/plugins/catalog.ts). A theme can't run
// anything: its templates are interpreted and its assets are only drawn. So
// how far one is trusted is shown, but nothing is refused for it.

const http = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage: statusMessage.slice(0, 300), data });

/** Where a theme came from. Kept with it, and with each version published since. */
export interface ThemeOrigin {
  source: "catalog" | "file";
  id: string;
  name: string;
  version: string;
  sha256: string;
  trust: InstalledTrust;
  publisher: string;
  license: string;
  url: string;
  /** Its values as they were installed. What differs from them was changed here. */
  base: unknown;
  /** Values the maker had, and the organisation has to fill in. */
  todo: string[];
  /** Everything it asked to be filled in so far. An update doesn't ask for those again. */
  asked: string[];
  /** What lets others pass its fonts on, by family. */
  fonts: Record<string, string>;
  /** The theme before the last update, until that is published, and what stayed although both sides had changed it. */
  previous?: { draft: unknown; origin: Omit<ThemeOrigin, "previous">; kept: string[] };
}
const originOf = (v: unknown) => (v ?? null) as ThemeOrigin | null;
/** The origin once a version is published: the update is accepted, and so is what is still empty. */
export function settledOrigin(v: unknown): Prisma.InputJsonValue | undefined {
  const o = originOf(v);
  if (!o) return undefined;
  const { previous: _, ...rest } = o;
  return { ...rest, todo: [] } as unknown as Prisma.InputJsonValue;
}

export function withoutTodo(v: unknown): Prisma.InputJsonValue | undefined {
  const o = originOf(v);
  return o ? ({ ...o, todo: [] } as unknown as Prisma.InputJsonValue) : undefined;
}

// ── The list ──

type Entry = Catalog["themes"][number];
type Version = Entry["versions"][number];
const newestOf = (e: Entry) => e.versions.filter((v) => !v.withdrawn).sort((a, b) => compareVersions(b.version, a.version))[0];

export async function themeOffers() {
  const catalog = await currentCatalog();
  const installed = await prisma.theme.findMany({ where: { archived: false, origin: { not: null as never } }, select: { id: true, name: true, origin: true } });
  const expired = !!catalog && isExpired(catalog);
  return (catalog?.themes ?? []).flatMap((e) => {
    const v = newestOf(e);
    if (!v) return [];
    const hashes = new Set(e.versions.map((x) => x.sha256));
    return {
      id: e.id, name: e.name, description: e.description, publisher: e.publisher, license: e.license, url: e.source, version: v.version, sha256: v.sha256, trust: v.trust, published: v.published, notes: v.notes, size: v.size,
      refused: expired ? "The list is out of date." : "",
      installed: installed.filter((t) => hashes.has(originOf(t.origin)!.sha256)).map((t) => ({ id: t.id, name: t.name })),
    };
  });
}

/** What an installed theme's makers have done with it since. Goes by the exact file, so another theme with its id can't take its place. */
async function listed(origin: ThemeOrigin): Promise<{ entry: Entry; now: Version; next: Version | null } | null> {
  const catalog = await currentCatalog();
  const entry = catalog?.themes.find((e) => e.versions.some((v) => v.sha256 === origin.sha256));
  if (!catalog || !entry) return null;
  const newest = isExpired(catalog) ? undefined : newestOf(entry);
  return { entry, now: entry.versions.find((v) => v.sha256 === origin.sha256)!, next: newest && compareVersions(newest.version, origin.version) > 0 ? newest : null };
}

export async function originSummary(raw: unknown, draft: ThemeTokens) {
  const o = originOf(raw);
  if (!o) return { origin: null, update: null, withdrawn: "", todo: [], undoable: false, kept: [] };
  const l = await listed(o);
  return {
    origin: { id: o.id, name: o.name, version: o.version, trust: l?.now.trust ?? o.trust, publisher: o.publisher, license: o.license, url: o.url },
    update: l?.next ? { version: l.next.version, sha256: l.next.sha256 } : null,
    withdrawn: l?.now.withdrawn?.reason ?? "",
    todo: openTodo(draft, o.todo, parseThemeTokens(o.base)).map((p) => themeValueLabel(p, draft.code)),
    undoable: !!o.previous,
    kept: o.previous?.kept ?? [],
  };
}

// Files are looked at more than once: on a card, in the preview, when installed.
const read = new Map<string, { theme: SharedTheme; size: number }>();
const MAX_KEPT = 48 * 1024 * 1024;

/** The file behind an entry of the list, exactly the one that was listed. */
export async function listedTheme(sha256: string): Promise<{ theme: SharedTheme; version: Version }> {
  const catalog = await currentCatalog();
  const entry = catalog?.themes.find((e) => e.versions.some((v) => v.sha256 === sha256));
  const version = entry?.versions.find((v) => v.sha256 === sha256);
  if (!entry || !version) throw notFound("That theme");
  const kept = read.get(sha256);
  if (kept) return { theme: kept.theme, version };
  let text: string;
  try {
    text = await fetchListed(version.file, MAX_THEME_BYTES);
  } catch (e) {
    throw http(502, e instanceof OutboundError ? e.message : "The theme couldn't be fetched.");
  }
  if (hashOf(text) !== sha256) throw http(502, "The file isn't the one on the list, so it isn't used.");
  const { theme } = openTheme(text);
  if (theme.id !== entry.id || theme.version !== version.version) throw http(502, "The file is another theme than the list says, so it isn't used.");
  read.set(sha256, { theme, size: text.length });
  let total = 0;
  for (const [key, v] of [...read].reverse()) if ((total += v.size) > MAX_KEPT) read.delete(key);
  return { theme, version };
}

export function openTheme(text: string) {
  try {
    return readTheme(text);
  } catch (e) {
    if (e instanceof PackageError) throw http(400, e.message);
    throw e;
  }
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
const library = () => prisma.componentDefinition.findMany({ orderBy: { name: "asc" } });

/** The components a theme uses, as they go into its file. */
export async function themeComponents(tokens: ThemeTokens): Promise<CustomComponentInput[]> {
  const all = await library();
  const used = new Set(usedComponents(tokens.code, all));
  return all.filter((c) => used.has(c.name)).map(asInput);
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
    const what = ({ template, css, args, inline }: CustomComponentInput) => ({ template, css, args, inline });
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
    if (!can(user, "components.manage")) throw http(403, "This theme brings components of its own, and your role can't add those. Ask an administrator.");
    await prisma.componentDefinition.createMany({ data: added.map((c) => ({ ...c, args: c.args as object[], createdById: user.id })) });
  }
  return { names, added: added.map((c) => c.name) };
}

const withComponents = (t: ThemeTokens, names: ReadonlyMap<string, string>): ThemeTokens =>
  t.code && [...names].some(([a, b]) => a !== b) ? { ...t, code: { ...t.code, templates: Object.fromEntries(Object.entries(t.code.templates).map(([k, s]) => [k, renameComponents(s, names)])) } } : t;

/** Stores the pictures and fonts a theme uses, and points it at them. */
export async function placeAssets(tokens: ThemeTokens, assets: { id: string; name: string; data: string }[], userId: string): Promise<ThemeTokens> {
  const used = new Set(themeAssetIds(tokens));
  const fonts = new Set(tokens.fonts.custom.map((f) => f.assetId));
  const logos = new Set([tokens.identity.logo?.assetId, tokens.identity.logoInverse?.assetId]);
  const to = new Map<string, string>();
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
  const origin: ThemeOrigin = { ...from, id: file.id, name: file.name, version: file.version, publisher: file.publisher, license: file.license, url: file.source ?? "", base: tokens, todo: settled.todo, asked: settled.todo, fonts: Object.fromEntries(fontLicenses(file, checked.tokens).map((f) => [f.family, f.license])) };
  return { tokens, components, origin };
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** A new theme here from a shared one, published so reports can use it. */
export async function installTheme(user: SessionUser, file: SharedTheme, from: From) {
  const org = await orgSettings();
  const ref = (id: string | null) => (id ? { assetId: id } : null);
  const { tokens, components, origin } = await bringIn(user, file, from, { companyName: org.orgName, logo: ref(org.logoId), logoInverse: ref(org.logoDarkId) });
  const taken = new Set((await prisma.theme.findMany({ where: { archived: false }, select: { name: true } })).map((t) => t.name));
  let name = file.name;
  for (let n = 2; taken.has(name); n++) name = `${file.name} (${n})`;
  const theme = await prisma.theme.create({ data: { name, description: file.description, draft: json(tokens), origin: json(origin), isDefault: (await prisma.theme.count({ where: { archived: false } })) === 0, createdById: user.id } });
  await publishThemeVersion(theme.id, `${file.name} ${file.version} by ${file.publisher}`, user.id);
  return { theme, components };
}

// ── Taking a new version ──

type Row = { id: string; draft: unknown; origin: unknown };

/** What a new version is about, and what stays because it was changed here. */
export async function aboutUpdate(t: Row) {
  const origin = originOf(t.origin);
  const l = origin && (await listed(origin));
  if (!origin || !l?.next) throw http(404, "There is no newer version of this theme.");
  const mine = parseThemeTokens(t.draft);
  return {
    from: origin.version,
    to: l.next.version,
    sha256: l.next.sha256,
    trust: l.next.trust,
    notes: l.entry.versions.filter((v) => !v.withdrawn && compareVersions(v.version, origin.version) > 0 && v.notes).map((v) => ({ version: v.version, notes: v.notes })),
    changed: labels(themeChanges(parseThemeTokens(origin.base), mine), mine),
  };
}
const labels = (paths: string[], t: ThemeTokens) => [...new Set(paths.filter((p) => !p.startsWith("identity.")).map((p) => themeValueLabel(p, t.code)))];

/**
 * Puts a new version into the draft. Everything changed here stays as it is,
 * and reports see nothing of it until someone publishes.
 */
export async function updateTheme(user: SessionUser, t: Row, sha256: string): Promise<{ version: string; kept: string[] }> {
  const about = await aboutUpdate(t);
  if (about.sha256 !== sha256) throw http(409, "There is a newer version by now. Look at it again.");
  const { theme: file, version } = await listedTheme(sha256);
  const { previous: _, ...old } = originOf(t.origin)!;
  const mine = parseThemeTokens(t.draft);
  const base = parseThemeTokens(old.base);
  const { tokens: next, origin } = await bringIn(user, file, { source: "catalog", sha256, trust: version.trust }, base.identity);
  let { tokens, kept } = mergeTheme(base, next, mine);
  // Files changed on both sides don't always fit together. Then the code stays as people here wrote it.
  if (mine.code && !sameValues(tokens.code, mine.code) && !sameValues(tokens.code, next.code)) {
    const names = [...BUILTIN_COMPONENT_NAMES, ...(await library()).map((c) => c.name)];
    if (checkThemeCode(tokens, names).length) {
      tokens = { ...tokens, code: mine.code };
      kept = ["code", ...kept.filter((k) => !k.startsWith("code"))];
    }
  }
  const todo = [...old.todo, ...origin.todo.filter((p) => !old.asked.includes(p))];
  const saved: ThemeOrigin = { ...origin, todo, asked: [...new Set([...old.asked, ...origin.asked])], previous: { draft: t.draft, origin: old, kept: labels(kept, tokens) } };
  await prisma.theme.update({ where: { id: t.id }, data: { draft: json(tokens), origin: json(saved) } });
  return { version: file.version, kept: saved.previous!.kept };
}

/** The draft from before the update. */
export async function undoUpdate(t: Row): Promise<void> {
  const previous = originOf(t.origin)?.previous;
  if (!previous) throw http(409, "There is no update to undo.");
  await prisma.theme.update({ where: { id: t.id }, data: { draft: json(previous.draft), origin: json(previous.origin) } });
}

// ── Sharing one of ours ──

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
  const last = t.shared as (ShareDetails & { hash?: string }) | null;
  const slug = t.name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40);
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
  const { hash: _, ...said } = last ?? { hash: "" };
  return {
    details: { id: namedAfterUs ? "" : slug === origin?.id ? `${slug.slice(0, 38)}-2` : slug, name: namedAfterUs ? "" : t.name.slice(0, 60), description: ours(t.description) ? "" : t.description.slice(0, 300), publisher: "", license: "MIT", source: "", fonts: origin?.fonts ?? {}, pictures: [], ...said, version: last ? `${major}.${minor}.${patch + 1}` : "1.0.0" } as ShareDetails,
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
  if (origin?.id === d.id && origin.publisher !== d.publisher) throw http(400, `"${d.id}" belongs to ${origin.publisher}. Choose another short id.`);
  const tokens = parseThemeTokens(t.draft);
  const { orgName } = await orgSettings();
  const names = [tokens.identity.companyName, orgName];
  const ready = prepareForSharing(tokens, { names, fonts: d.fonts, pictures: d.pictures });
  const components = await themeComponents(ready.tokens);

  const to = new Map<string, string>();
  const assets: SharedTheme["assets"] = [];
  const drawings: Record<string, string> = {};
  const stored = new Map((await prisma.asset.findMany({ where: { id: { in: themeAssetIds(ready.tokens) } } })).map((a) => [a.id, a]));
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
  const text = writeTheme({ id: d.id, name: d.name, version: d.version, description: d.description, publisher: d.publisher, license: d.license, ...(d.source && { source: d.source }), tokens: moveThemeAssets(ready.tokens, to), demo: ready.demo, components, assets });
  const { theme: file, hash } = openTheme(text);
  requireWorking(file);
  const code = Object.fromEntries(components.flatMap((c) => [[`${c.name} (component)`, [c.label, c.description, c.template].join("\n")], [`${c.name} (component), CSS`, c.css], [`${c.name} (component), properties`, JSON.stringify(c.args, null, 1)]]));
  return { text, sha256: hash, file, changes: ready.changes, mentions: findMentions({ "Its name": d.name, "What it is like": d.description, ...themeCodeFiles(ready.tokens.code), ...code, ...drawings }, names) };
}
