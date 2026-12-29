import { createHash } from "node:crypto";
import {
  DEFAULT_THEME_TOKENS, customComponentInputSchema, ownFields, parseThemeTokens, readToken, safeParseThemeTokens, sameValues, settleTheme, themeAssetIds, themeExportSchema, themePlace, writeToken,
  type OwnIdentity, type ThemeOrigin, type ThemeTokens,
} from "@flawtrail/core";
import { ASSET_LIMITS, type Row } from "@flawtrail/db";
import { MAX_THEME_BYTES, THEME_FORMAT, assetType, holdsMoreThanADrawing, type SharedTheme } from "@flawtrail/plugin-kit/theme";
import { ThemeFileError, themeFromFiles, themeToFiles } from "@flawtrail/plugin-kit/theme-files";
import { checkReadTheme, placeProblem } from "@flawtrail/renderer/theme-files";
import type { AgentThemeChange } from "./agent-tools";
import { flawtrailVersion } from "./plugins/version";
import { librarySame, placeAssets, themeComponents, themeSlug, type ShareDetails } from "./shared-themes";
import { openTheme } from "./theme-sources";

// A theme's draft as the files of the folder it can be kept in, and those files
// back as a draft. What is in the files comes from agents and scripts, so it is as
// little trusted as a theme from the internet: templates are checked and never run,
// pictures and fonts are looked at by their first bytes, and what is stored here
// already is only named, never by somebody else.

export type ThemeFiles = Record<string, string>;
export interface ThemeAsset {
  id: string;
  file: string;
  name: string;
  type: string;
  size: number;
  sha256: string;
  license?: string;
}
export interface ThemeIssueAt {
  file: string;
  line?: number;
  column?: number;
  message: string;
}
type Stored = Pick<Row<"Theme">, "name" | "description"> & { draft: unknown; origin: unknown; shared: unknown };

/** Files that aren't a theme at all, so nothing can be kept of them. */
export class ThemeRefused extends Error {
  issues: ThemeIssueAt[];
  constructor(issues: ThemeIssueAt[]) {
    super(issues[0]!.message);
    this.name = "ThemeRefused";
    this.issues = issues;
  }
}
const refuse = (file: string, message: string) => new ThemeRefused([{ file, message }]);

/** In place of the content of a picture or font that is stored here. It isn't base64, so nobody can send one. */
const STORED = "stored:";
const storedId = (data: string) => (data.startsWith(STORED) ? data.slice(STORED.length) : null);
const ENDING: Record<string, string> = { "image/jpeg": "jpg", "image/svg+xml": "svg" };
export const assetFile = (id: string, type: string) => `assets/${id}.${ENDING[type] ?? type.split("/")[1]}`;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const asJson = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

/** The values that say something else than Flawtrail does by itself: the rest would only have to be read. */
function ownValues({ code: _, ...values }: ThemeTokens): Record<string, unknown> {
  const { code: __, ...standard } = DEFAULT_THEME_TOKENS;
  const differs = (v: Record<string, unknown>, from: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (sameValues(x, from[k]) ? [] : [[k, isObject(x) && isObject(from[k]) ? differs(x, from[k]) : x]])));
  const own = differs(values, standard);
  return sameValues(parseThemeTokens(own), { ...values, code: null }) ? own : values;
}

/** A theme's draft as files. Its pictures and fonts are in `assets`, and their files say which they are. */
export async function filesOfTheme(t: Stored): Promise<{ files: ThemeFiles; assets: ThemeAsset[] }> {
  const tokens = parseThemeTokens(t.draft);
  const [shared, origin] = [t.shared as Partial<ShareDetails> | null, t.origin as ThemeOrigin | null];
  const licenses = { ...origin?.fonts, ...shared?.fonts };
  const rows = new Map((await db.Asset.where((a) => a.id.in(themeAssetIds(tokens))).all()).map((a) => [a.id, a]));
  const assets = [...new Set(themeAssetIds(tokens))].flatMap((id): ThemeAsset[] => {
    const a = rows.get(id);
    if (!a) return [];
    const license = licenses[tokens.fonts.custom.find((f) => f.assetId === id)?.family ?? ""];
    return [{ id, file: assetFile(id, a.mime), name: (a.originalName.trim() || id).slice(0, 120), type: a.mime, size: a.size, sha256: a.sha256, ...(license && { license }) }];
  });
  const files = themeToFiles({
    id: shared?.id ?? (themeSlug(t.name).length > 1 ? themeSlug(t.name) : "theme"),
    name: t.name.slice(0, 60),
    version: shared?.version ?? origin?.version ?? "1.0.0",
    description: (t.description.trim() || t.name).slice(0, 300),
    publisher: shared?.publisher || (await orgSettings()).orgName.trim().slice(0, 80) || "Unknown",
    license: shared?.license ?? origin?.license ?? "All rights reserved",
    minFlawtrail: origin?.minFlawtrail,
    demo: [],
    tokens: { ...ownValues(tokens), ...(tokens.code && { code: tokens.code }) },
    components: await themeComponents(tokens),
    assets: [],
  });
  const about = JSON.parse(files["theme.json"]!) as object;
  files["theme.json"] = asJson({ ...about, ...(assets.length && { assets: assets.map(({ id, name, file, license }) => ({ id, name, file, license })) }) });
  for (const a of assets) files[a.file] = STORED + a.id;
  return { files, assets };
}

/** A theme that came as one file: shared with others, or exported from a Flawtrail. */
export function filesFromOne(text: string): ThemeFiles {
  let sent: unknown;
  try {
    sent = JSON.parse(text);
  } catch {
    throw refuse("file", "This isn't a theme file: it isn't JSON.");
  }
  if (isObject(sent) && sent.format === THEME_FORMAT) return themeToFiles(openTheme(text, flawtrailVersion()).theme);
  const file = themeExportSchema.safeParse(sent).data;
  if (!file || !isObject(file.tokens)) throw refuse("file", "This isn't a theme file.");
  const { name, description, tokens, components, assets } = file;
  return themeToFiles({
    id: "theme", name, description, version: "1.0.0", publisher: "", license: "", demo: [], tokens,
    components: components.filter((c): c is { name: string } => isObject(c) && typeof c.name === "string"),
    assets: assets.map(({ id, name, data }) => ({ id, name, data })),
  });
}

/** What each file says, in a few letters: enough to tell later which ones changed. */
export const printsOf = (files: ThemeFiles): Record<string, string> => Object.fromEntries(Object.entries(files).map(([f, text]) => [f, createHash("sha256").update(text).digest("base64url").slice(0, 8)]));
export const differing = (a: Record<string, string>, b: Record<string, string>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();

// ── Changing them ──

/** The files with the changes in them. `sent`: the pictures and fonts that were uploaded, by their id here. */
export function changeFiles(now: ThemeFiles, change: AgentThemeChange, sent: Map<string, { type: string }>): ThemeFiles {
  const isAsset = (f: string) => f.startsWith("assets/");
  const files = new Map(Object.entries(now).filter(([f]) => !change.replace || isAsset(f)));
  for (const [file, sentText] of Object.entries(change.files ?? {})) {
    if (sentText === null) {
      files.delete(file);
      continue;
    }
    // Programs often break base64 into lines.
    const text = isAsset(file) ? sentText.replace(/\s/g, "") : sentText;
    if (isAsset(file) && !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw refuse(file, `${file} has to be base64.`);
    files.set(file, text);
  }
  let about: unknown;
  try {
    about = JSON.parse(files.get("theme.json") ?? "");
  } catch {
    // Reading them says on which line.
  }
  if (isObject(about)) {
    const list = Array.isArray(about.assets) ? (about.assets as { id?: unknown; file?: unknown }[]) : [];
    let assets = list.filter((a) => change.files?.[String(a?.file)] !== null);
    for (const { id, fileId } of change.assets ?? []) {
      const file = assetFile(id, sent.get(fileId)!.type);
      files.set(file, STORED + fileId);
      assets = [...assets.filter((a) => a.id !== id), { ...list.find((a) => a.id === id), id, name: id, file } as object];
    }
    const values = isObject(about.values) ? structuredClone(about.values) : {};
    for (const [path, value] of Object.entries(change.values ?? {})) putValue(values, path, value);
    if (change.values || change.assets || assets.length !== list.length) files.set("theme.json", asJson({ ...about, values, assets }));
    // What is stored here and no longer named was taken out of theme.json.
    for (const [f, text] of files) if (isAsset(f) && storedId(text) && !assets.some((a) => a.file === f)) files.delete(f);
  }
  return Object.fromEntries(files);
}

function putValue(values: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  let at = values;
  for (const k of keys) {
    if (!Object.hasOwn(at, k) || !isObject(at[k])) {
      if (value === null) return;
      at[k] = {};
    }
    at = at[k] as Record<string, unknown>;
  }
  if (value === null) delete at[last];
  else at[last] = value;
}

// ── Reading them ──

export interface ReadThemeFiles {
  about: Omit<SharedTheme, "format" | "tokens" | "components" | "assets">;
  /** The pictures and fonts are still by the name they have in the files. */
  tokens: ThemeTokens;
  /** Which values of the theme's company the files say themselves, and which they don't mention at all. */
  says: (path: string) => boolean;
  leavesOut: (key: keyof OwnIdentity) => boolean;
  /** What keeps it from working. */
  issues: ThemeIssueAt[];
  /** What does nothing. */
  notes: ThemeIssueAt[];
  /** The ones that go along with the files, and where the stored ones are. */
  added: SharedTheme["assets"];
  stored: Map<string, string>;
  /** What lets others pass a font on, by what the files call it. */
  licenses: Map<string, string>;
}

/** The theme in these files. Throws ThemeRefused when they aren't one; a template with a mistake in it is only an issue. `types`: of what is stored here, by its id. */
export async function readThemeFiles(files: ThemeFiles, types: Map<string, { type: string }>): Promise<ReadThemeFiles> {
  let read: ReturnType<typeof themeFromFiles>;
  try {
    read = themeFromFiles(files);
  } catch (e) {
    if (e instanceof ThemeFileError) throw new ThemeRefused([placeProblem(files, e)]);
    throw e;
  }
  const { tokens: said, components, assets, ...about } = read;
  const parsed = safeParseThemeTokens(said);
  if (!parsed.success) {
    throw new ThemeRefused(parsed.error.issues.slice(0, 20).map((i) => {
      const at = themePlace(i.path);
      return placeProblem(files, { ...at, message: at.path.length ? `${at.path.join(".")}: ${i.message}` : i.message });
    }));
  }
  const tokens = parsed.data;

  // Reports of every theme draw the library's components, so only people add to it.
  for (const raw of components) {
    const c = customComponentInputSchema.safeParse(raw);
    if (!c.success || !(await librarySame(c.data))) {
      throw refuse(`components/${raw.name}`, `The library here has no component ${raw.name} like this one, and only people can add to it. Put it in the theme instead, as components/${raw.name}.vue and components/${raw.name}.json, and write it as <theme-${raw.name}>.`);
    }
  }

  const used = new Set(themeAssetIds(tokens));
  const fonts = new Set(tokens.fonts.custom.map((f) => f.assetId));
  const formats: Record<string, ThemeTokens["fonts"]["custom"][number]["format"]> = { "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "truetype", "font/otf": "opentype" };
  const [added, stored]: [SharedTheme["assets"], Map<string, string>] = [[], new Map()];
  const notes: ThemeIssueAt[] = [];
  let size = 0;
  for (const [i, a] of assets.entries()) {
    const file = Object.keys(files).find((f) => f.startsWith("assets/") && files[f] === a.data)!;
    const here = storedId(a.data);
    const bytes = here ? null : Buffer.from(a.data, "base64");
    const type = here ? types.get(here)?.type : assetType(bytes!);
    if (!type) throw refuse(file, here ? `${file} isn't stored here any more.` : `${file} isn't a picture or a font.`);
    const kind = type.startsWith("font/") ? "font" : "image";
    if (bytes && bytes.length > ASSET_LIMITS[kind]) throw refuse(file, `${file} is too large. A ${kind === "font" ? "font" : "picture"} can be ${ASSET_LIMITS[kind] / 1024 / 1024} MB at most.`);
    if (bytes && type === "image/svg+xml" && holdsMoreThanADrawing(bytes)) throw refuse(file, `${file} holds more than a drawing: a script or something like it.`);
    if (!used.has(a.id)) {
      notes.push(placeProblem(files, { file: "theme.json", path: ["assets", i], message: `No value uses "${a.id}", so it isn't kept.` }));
      continue;
    }
    if (fonts.has(a.id) !== (kind === "font")) throw new ThemeRefused([placeProblem(files, { file: "theme.json", path: ["assets", i], message: fonts.has(a.id) ? `"${a.id}" is a picture, and a value uses it as a font.` : `"${a.id}" is a font, and a value uses it as a picture.` })]);
    // Browsers skip a font that is something else than its values say.
    for (const f of tokens.fonts.custom) if (f.assetId === a.id) f.format = formats[type] ?? f.format;
    size += bytes?.length ?? 0;
    if (here) stored.set(a.id, here);
    else added.push(a);
  }
  const text = Object.entries(files).reduce((n, [f, t]) => n + (f.startsWith("assets/") ? 0 : Buffer.byteLength(t)), 0);
  if (size + text > MAX_THEME_BYTES) throw refuse("theme.json", `A theme can be at most ${MAX_THEME_BYTES / 1024 / 1024} MB.`);

  const checked = checkReadTheme(files, { ...read, components: await themeComponents(tokens), assets: assets.filter((a) => used.has(a.id)) });
  const own = said.identity as Record<string, unknown> | undefined;
  return {
    about, tokens, added, stored,
    licenses: new Map(assets.flatMap((a) => (a.license && fonts.has(a.id) ? [[a.id, a.license] as const] : []))),
    says: (path) => !about.demo.includes(path) && !!own?.[path.slice("identity.".length)],
    leavesOut: (key) => own?.[key] === undefined,
    issues: checked.problems,
    notes: [...notes, ...checked.notes],
  };
}

const ref = (id: string | null) => (id ? { assetId: id } : null);

/**
 * The values with their pictures and fonts stored here. What the files say is made up stays as it is in `now`; a new theme gets this
 * organisation's name and logo there. `whole`: a folder that knows of no company was sent, so the name and logo that are there stay too.
 */
export async function placeDraft(read: ReadThemeFiles, now: ThemeTokens | null, userId: string, whole = false): Promise<ThemeTokens> {
  const { about, says } = read;
  const tokens = await placeAssets(read.tokens, read.added, userId, read.stored);
  if (!now) {
    const org = await orgSettings();
    const own = <K extends keyof OwnIdentity>(key: K, ours: OwnIdentity[K]) => (says(`identity.${key}`) ? tokens.identity[key] : ours);
    return settleTheme(tokens, about.demo, { companyName: own("companyName", org.orgName), logo: own("logo", ref(org.logoId)), logoInverse: own("logoInverse", ref(org.logoDarkId)) }).tokens;
  }
  const keep = <K extends keyof OwnIdentity>(key: K) => {
    if (whole && read.leavesOut(key)) tokens.identity[key] = now.identity[key];
  };
  keep("companyName");
  keep("logo");
  keep("logoInverse");
  const fields = new Set(ownFields(tokens.code).map((f) => f.key));
  for (const path of about.demo) {
    const key = path.startsWith("settings.") ? path.slice("settings.".length) : null;
    if (key === null) writeToken(tokens, path, readToken(now, path));
    else if (now.settings[key] !== undefined && fields.has(key)) tokens.settings[key] = now.settings[key];
    else delete tokens.settings[key];
  }
  return parseThemeTokens(tokens);
}

/** Pictures and fonts a theme may point at without anybody sending them: its own, and the logos of the organisation. */
export async function themeOwnAssets(...drafts: unknown[]): Promise<Set<string>> {
  const { logoId, logoDarkId } = await orgSettings();
  return new Set([logoId, logoDarkId, ...drafts.flatMap((d) => (d ? themeAssetIds(parseThemeTokens(d)) : []))].filter((id): id is string => !!id));
}
