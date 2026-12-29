import { ownFields, readToken, themeComponentFile, themePlace, THEME_TOKEN_FIELDS, writeToken, type ThemeCode, type ThemeOwnField } from "./theme-code";
import { DEFAULT_THEME_TOKENS, parseThemeTokens, type AssetRef, type ThemeTokens } from "./theme";

// Report themes on their way between organisations.
//
// Sharing takes out whose theme it is and fills the gaps with a made-up
// company, noting which values those are. Installing puts the new
// organisation's own name and logo there and empties the other words, so no
// made-up name or address ends up in a real report. Drawn pictures say nothing
// about anyone: they stay until somebody chooses another. An update changes
// only what nobody here changed since.

/** The made-up company. The domain and the number belong to nobody. */
export const DEMO = { company: "Fjellvakt Security", short: "Fjellvakt", email: "security@example.com", web: "www.example.com", phone: "+47 00 00 00 00", address: "Example Street 1, 0001 Oslo" } as const;

// ── Pictures of the made-up company ──

export const DEMO_ASSETS = { logo: "demo-logo", logoInverse: "demo-logo-inverse", picture: "demo-picture" } as const;

const LETTERS: Record<string, string> = {
  F: "M0 14V0h9M0 7h7", J: "M8 0v9.5a4 4 0 0 1-8 0", E: "M9 14H0V0h9M0 7h7", L: "M0 0v14h8", V: "m0 0 5 14L10 0", A: "m0 14 5-14 5 14M2 9.5h6", K: "M0 0v14M9 0 0 8.5M3.7 5.2 9.5 14", T: "M0 0h10M5 0v14",
};
const logo = (color: string) => {
  let x = 0;
  const letters = [...DEMO.short.toUpperCase()].map((l) => {
    const at = x;
    x += l === "A" || l === "V" || l === "T" || l === "K" ? 14 : 13;
    return `<path transform="translate(${54 + at} 17)" d="${LETTERS[l]}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(58 + x) * 4}" height="192" viewBox="0 0 ${58 + x} 48"><path fill="${color}" d="M2 40 18 10l7 13 4-7 13 24H30l-9-16-9 16z"/><g fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="bevel">${letters.join("")}</g></svg>`;
};
const picture = (deep: string, warm: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754" viewBox="0 0 1240 1754" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="${deep}"/><stop offset="1" stop-color="${warm}"/></linearGradient></defs><path fill="${deep}" d="M0 0h1240v1754H0z"/><path fill="url(#a)" opacity=".55" d="M0 0h1240v1754H0z"/><circle cx="880" cy="620" r="150" fill="#fff" opacity=".16"/><g fill="#fff"><path opacity=".09" d="m0 930 210-160 170 110 260-250 230 200 160-120 210 170v874H0z"/><path opacity=".09" d="m0 1130 260-140 190 90 240-190 250 210 300-120v774H0z"/></g><path fill="#000" opacity=".16" d="m0 1340 330-150 260 120 300-170 350 160v454H0z"/><path fill="#000" opacity=".2" d="m0 1530 380-130 330 110 530-190v434H0z"/></svg>`;

/** The picture behind one of DEMO_ASSETS, in the theme's own colours. */
export function demoAsset(id: string, t: ThemeTokens): string | null {
  if (id === DEMO_ASSETS.logo) return logo(t.colors.heading.slice(0, 7));
  if (id === DEMO_ASSETS.logoInverse) return logo("#ffffff");
  return id === DEMO_ASSETS.picture ? picture(t.colors.primary.slice(0, 7), t.colors.accent.slice(0, 7)) : null;
}

// ── Finding what gives a company away ──

const COMMON = new Set(["security", "company", "group", "digital", "cyber", "report", "reports", "data", "the", "norsk", "norwegian", "nordic", "global", "information", "department", "technology", "consulting"]);
/** The names to look for: each in full, and its first word when that is a name of its own. */
export function companyNames(names: readonly string[]): string[] {
  const full = names.map((n) => n.trim()).filter((n) => n.length > 1 && n.toLowerCase() !== "company");
  const first = full.map((n) => n.split(/\s+/)[0]!).filter((w) => w.length > 3 && !COMMON.has(w.toLowerCase()));
  return [...new Set([...full, ...first])].sort((a, b) => b.length - a.length);
}
const word = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
const MAIL = /[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)+/gi;
const WEB = /\b(?:https?:\/\/|www\.)(?!(?:www\.)?(?:example\.|w3\.org))[^\s"'<>()]+/gi;
const PHONE = /(?<![\w+])\+\d[\d ()-]{6,16}\d(?!\w)/g;
const CONTACTS: [RegExp, string][] = [[MAIL, DEMO.email], [WEB, DEMO.web], [PHONE, DEMO.phone]];

export interface Mention {
  file: string;
  line: number;
  text: string;
}
/** Names, addresses and numbers in a theme's code. Nobody but its author can tell whether they matter. */
export function findMentions(files: Record<string, string>, names: readonly string[]): Mention[] {
  const out: Mention[] = [];
  const looks = [...companyNames(names).map(word), MAIL, WEB, PHONE];
  for (const [file, source] of Object.entries(files)) {
    source.split("\n").forEach((text, i) => {
      const found = new Set(looks.flatMap((r) => [...text.replaceAll(DEMO.phone, "").matchAll(r)].map((m) => m[0])));
      // A company's first word inside its full name is the same mention.
      for (const f of found) if (![...found].some((o) => o !== f && o.includes(f))) out.push({ file, line: i + 1, text: f.slice(0, 120) });
    });
  }
  return out.slice(0, 200);
}

/** The code of a theme as the files people see in the designer. */
export function themeCodeFiles(code: ThemeCode | null): Record<string, string> {
  if (!code) return {};
  const components = Object.entries(code.components ?? {}).flatMap(([name, c]) => {
    const { template, css, docx, args, ...about } = c;
    const said = { ...about, ...(args && { properties: args }) };
    return [
      [`components/${name}.vue`, themeComponentFile({ template, css })],
      ...(docx === undefined ? [] : [[`components/${name}.docx.vue`, docx]]),
      ...(Object.keys(said).length ? [[`components/${name}.json`, JSON.stringify(said, null, 2)]] : []),
    ];
  });
  return { ...Object.fromEntries(Object.entries(code.templates).map(([n, s]) => [`${n}.vue`, s])), ...Object.fromEntries(components), "styles.css": code.styles, "settings.json": JSON.stringify(code.settings, null, 2) };
}

// ── Sharing ──

export interface ShareChoices {
  /** The company in the theme and the organisation itself. */
  names: string[];
  /** The licence of each uploaded font that goes along, by family. Without one it stays behind. */
  fonts: Record<string, string>;
  /** Pictures that go along: "cover.image", "settings.photo". */
  pictures: string[];
}
export interface ThemeForSharing {
  tokens: ThemeTokens;
  /** Which values are made up. */
  demo: string[];
  /** What was replaced, in words. */
  changes: { label: string; to: string }[];
}

const SLOTS = ["header.left", "header.center", "header.right", "footer.left", "footer.center", "footer.right"];
const guess = (f: ThemeOwnField): string => {
  const about = `${f.key} ${f.label}`.toLowerCase();
  if (/mail/.test(about)) return DEMO.email;
  if (/phone|telefon|mobil/.test(about)) return DEMO.phone;
  if (/web|url|site|nettsted/.test(about)) return DEMO.web;
  if (/address|adresse|street/.test(about)) return DEMO.address;
  if (/company|organi[sz]ation|firma|selskap/.test(about)) return DEMO.company;
  if (/name|contact|person|navn|kontakt/.test(about)) return "Kari Nordmann";
  return "An example of your own text.";
};
const words = (path: string) => path.replace(/([A-Z])/g, " $1").replace(/\./g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** What a value is called in the designer. */
export function themeValueLabel(path: string, code: ThemeCode | null): string {
  if (path.startsWith("settings.")) return ownFields(code).find((f) => f.key === path.slice(9))?.label ?? words(path.slice(9));
  if (path.startsWith("code.templates.")) return `${path.slice(15)}.vue`;
  if (path.startsWith("code.components.")) return themePlace(path.split(".")).file;
  const fixed: Record<string, string> = { code: "The layout written as code", "code.styles": "styles.css", "code.settings": "settings.json", labels: "Classification", findingFields: "Fields on findings", "colors.palette": "Chart colours", "fonts.custom": "Uploaded fonts", settings: "The theme's own settings" };
  return fixed[path] ?? THEME_TOKEN_FIELDS[path]?.label ?? words(path);
}

/** The theme with a made-up company in place of the real one. Its code is left alone: see findMentions. */
export function prepareForSharing(input: ThemeTokens, choices: ShareChoices): ThemeForSharing {
  const t = structuredClone(input);
  const demo = new Set<string>(["identity.companyName"]);
  const changes: ThemeForSharing["changes"] = [{ label: "Company name", to: DEMO.company }];
  const change = (path: string, to: string) => (demo.add(path), changes.push({ label: themeValueLabel(path, t.code), to }));
  const names = companyNames(choices.names);
  const rename = (s: string, to: (name: string) => string) => names.reduce((x, n) => x.replace(word(n), to(n)), s);
  const plain = (s: string) => rename(s, (n) => (n.includes(" ") ? DEMO.company : DEMO.short));

  t.identity.companyName = DEMO.company;
  for (const [key, id] of [["logo", DEMO_ASSETS.logo], ["logoInverse", DEMO_ASSETS.logoInverse]] as const) {
    if (!t.identity[key]) continue;
    t.identity[key] = { assetId: id };
    change(`identity.${key}`, "a logo of the made-up company");
  }
  if (t.cover.image && !choices.pictures.includes("cover.image")) {
    t.cover.image = { assetId: DEMO_ASSETS.picture };
    change("cover.image", "a drawn picture");
  }
  if (t.cover.footerText.trim()) {
    t.cover.footerText = `${DEMO.company}, ${DEMO.address}`;
    change("cover.footerText", t.cover.footerText);
  }

  // Named after fields only this organisation has.
  if (t.cover.fields.length) changes.push({ label: "Fields on the cover", to: "none, they are your own" });
  t.cover.fields = [];

  // Headers and footers have a word for the company, which then fits everyone.
  for (const path of [...SLOTS, "watermark.text"]) {
    const before = String(readToken(t, path));
    let text = SLOTS.includes(path) ? rename(before, () => "{company}") : plain(before);
    const named = text;
    for (const [look, to] of CONTACTS) text = text.replace(look, to);
    if (text === before) continue;
    writeToken(t, path, text);
    if (text !== named) change(path, text);
    else changes.push({ label: themeValueLabel(path, t.code), to: text });
  }
  for (const l of t.labels) {
    const name = plain(l.name).slice(0, 40);
    if (name !== l.name) changes.push({ label: "Classification", to: name });
    l.name = name;
  }

  for (const f of t.findingFields) {
    const before = JSON.stringify(f);
    f.label = plain(f.label).slice(0, 80);
    f.help = plain(f.help).slice(0, 300);
    f.options = [...new Set(f.options.map((o) => plain(o).slice(0, 80)))];
    if (JSON.stringify(f) !== before) changes.push({ label: "Fields on findings", to: f.label });
  }

  // Colours, sizes and choices are the design. Words and pictures are the company's.
  for (const f of ownFields(t.code)) {
    const value = t.settings[f.key];
    if (value === undefined || (f.type !== "text" && f.type !== "textarea" && f.type !== "image")) continue;
    const path = `settings.${f.key}`;
    if (f.type === "image") {
      if (!value || choices.pictures.includes(path)) continue;
      t.settings[f.key] = DEMO_ASSETS.picture;
      change(path, "a drawn picture");
    } else if (value === (f.default ?? "")) delete t.settings[f.key];
    else if (f.default) {
      delete t.settings[f.key];
      changes.push({ label: f.label, to: "what the theme says by default" });
    } else {
      t.settings[f.key] = guess(f);
      change(path, guess(f));
    }
  }

  const left = new Set(t.fonts.custom.map((f) => f.family).filter((f) => !choices.fonts[f]));
  t.fonts.custom = t.fonts.custom.filter((f) => !left.has(f.family));
  for (const key of ["heading", "body", "mono"] as const) if (left.has(t.fonts[key])) t.fonts[key] = DEFAULT_THEME_TOKENS.fonts[key];
  for (const f of ownFields(t.code)) if (f.type === "font" && left.has(String(t.settings[f.key]))) delete t.settings[f.key];
  for (const family of left) changes.push({ label: `The font ${family}`, to: "a built-in one" });

  return { tokens: parseThemeTokens(t), demo: [...demo], changes };
}

// ── Where a theme came from ──

/** Kept with a theme that wasn't made here, and with each version published since. */
export interface ThemeOrigin {
  /** The signed list, the files that come with Flawtrail, or a file somebody added. */
  source: "catalog" | "bundled" | "file";
  id: string;
  name: string;
  version: string;
  sha256: string;
  trust: string;
  publisher: string;
  license: string;
  url: string;
  /** The oldest Flawtrail it works in, when it says so. */
  minFlawtrail?: string;
  /** Its values as they were installed. What differs from them was changed here. */
  base: unknown;
  /** Values the maker had, and the organisation has to fill in. */
  todo: string[];
  /** Everything it asked to be filled in so far. An update doesn't ask for those again. */
  asked: string[];
  /** What lets others pass its fonts on, by family. */
  fonts: Record<string, string>;
  /** The theme before the last update, until that is published, and what stayed although both sides had changed it. */
  previous?: { draft: unknown; origin: Omit<ThemeOrigin, "previous"> | null; kept: string[] };
}

interface ThemeFile extends Pick<ThemeOrigin, "id" | "name" | "version" | "publisher" | "license"> {
  source?: string;
  minFlawtrail?: string;
  assets: { id: string; license?: string }[];
}
/** The origin of a theme from this file. `fonts` are the ones it has there, and `base` is what became of it here. */
export const themeOrigin = (file: ThemeFile, from: Pick<ThemeOrigin, "source" | "sha256" | "trust">, { fonts, base, todo }: { fonts: ThemeTokens["fonts"]["custom"]; base: ThemeTokens; todo: string[] }): ThemeOrigin => ({
  ...from, id: file.id, name: file.name, version: file.version, publisher: file.publisher, license: file.license, url: file.source ?? "", ...(file.minFlawtrail && { minFlawtrail: file.minFlawtrail }),
  base, todo, asked: todo,
  fonts: Object.fromEntries(fonts.map((f) => [f.family, file.assets.find((a) => a.id === f.assetId)?.license ?? ""])),
});

/** The origin once a version is published: the update is accepted, and so is what is still empty. */
export function settledOrigin({ previous: _, ...origin }: ThemeOrigin): ThemeOrigin {
  return { ...origin, todo: [] };
}

// ── Installing ──

export interface OwnIdentity {
  companyName: string;
  logo: AssetRef;
  logoInverse: AssetRef;
}

/** The theme for this organisation: its own name and logo, and no words about anyone else. `todo` is what's left to fill in. */
export function settleTheme(input: ThemeTokens, demo: readonly string[], own: OwnIdentity): { tokens: ThemeTokens; todo: string[] } {
  const t = structuredClone(input);
  const todo: string[] = [];
  const hadLogo = !!(t.identity.logo || t.identity.logoInverse);
  t.identity = { ...t.identity, companyName: own.companyName, logo: own.logo, logoInverse: own.logoInverse };
  if (hadLogo && !own.logo && !own.logoInverse) todo.push("identity.logo");
  const fields = ownFields(t.code);
  for (const path of new Set(demo)) {
    if (path.startsWith("identity.")) continue;
    const own = path.startsWith("settings.") ? fields.find((f) => f.key === path.slice(9)) : undefined;
    const type = own?.type ?? THEME_TOKEN_FIELDS[path]?.type;
    if (type !== "text" && type !== "textarea" && type !== "image") continue;
    if (type !== "image") {
      if (own) delete t.settings[own.key];
      else writeToken(t, path, "");
    }
    todo.push(path);
  }
  return { tokens: parseThemeTokens(t), todo };
}

/** What of `todo` is still as it was installed, `base`. */
export function openTodo(t: ThemeTokens, todo: readonly string[], base: ThemeTokens): string[] {
  const read = (x: ThemeTokens, path: string) => (path.startsWith("settings.") ? x.settings[path.slice(9)] : readToken(x, path)) || null;
  return todo.filter((path) => sameValues(read(t, path), read(base, path)));
}

// ── Updating ──

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** The same values, whatever order they were stored in. */
export function sameValues(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValues(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameValues(a[k], b[k]));
}

/**
 * A new version of a theme, `next`, on top of what the organisation made of the
 * old one. `base` is the old version as it was installed. Whatever differs
 * from it was changed here, and stays; `kept` names those the new version
 * wanted to change too.
 */
export function mergeTheme(base: ThemeTokens, next: ThemeTokens, mine: ThemeTokens): { tokens: ThemeTokens; kept: string[] } {
  const kept: string[] = [];
  const merge = (b: unknown, n: unknown, m: unknown, path: string[]): unknown => {
    if (sameValues(m, b)) return n;
    if (sameValues(n, b) || sameValues(n, m)) return m;
    if (isObject(b) && isObject(n) && isObject(m)) {
      const out: Record<string, unknown> = {};
      for (const k of new Set([...Object.keys(n), ...Object.keys(m)])) {
        const v = merge(b[k], n[k], m[k], [...path, k]);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    kept.push(path.join("."));
    return m;
  };
  return { tokens: parseThemeTokens(merge(base, next, mine, [])), kept };
}

/** Where two themes differ, as paths. */
export function themeChanges(a: ThemeTokens, b: ThemeTokens): string[] {
  const out: string[] = [];
  const look = (x: unknown, y: unknown, path: string[]) => {
    if (sameValues(x, y)) return;
    if (isObject(x) && isObject(y)) for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) look(x[k], y[k], [...path, k]);
    else out.push(path.join("."));
  };
  look(a, b, []);
  return out;
}
