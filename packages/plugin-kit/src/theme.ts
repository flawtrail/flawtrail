import { z } from "zod";
import { explainIssue, needsWords, PLUGIN_ID, versionSchema, worksIn } from "./manifest.ts";
import { hashOf, imageType, PackageError } from "./package.ts";

// A shared report theme: one JSON file with its values and templates, its
// fonts and pictures, and the components it uses. As with plugins, the SHA-256
// is its identity.
//
// This checks the file. Whether the values and templates in it work is up to
// the app and `pnpm theme:check`, which know the theme engine.

export const THEME_FORMAT = "report-theme/1";
export const THEME_ENDING = ".report-theme.json";
export const MAX_THEME_BYTES = 12 * 1024 * 1024;

const line = (max: number) => z.string().trim().min(1).max(max);
const asset = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  name: line(120),
  data: z.base64(),
  /** What lets everyone pass this on. Fonts must say it. */
  license: line(80).optional(),
});

const themeSchema = z.strictObject({
  format: z.literal(THEME_FORMAT, { error: "This isn't a shared report theme." }),
  id: z.string().min(2).max(40).regex(PLUGIN_ID, "Use small letters, digits and dashes (quiet-serif)."),
  name: line(60),
  version: versionSchema,
  description: line(300),
  publisher: line(80),
  /** Of the theme itself. Each font has its own. */
  license: line(60),
  source: z.url({ protocol: /^https$/, error: "Use an address that starts with https://." }).max(300).optional(),
  /** The oldest Flawtrail it works in, when it needs something that is new there. */
  minFlawtrail: versionSchema.optional(),
  tokens: z.record(z.string(), z.unknown()),
  assets: z.array(asset).max(40).default([]),
  components: z.array(z.looseObject({ name: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/) })).max(40).default([]),
  /** Which values are made up, like the company's name: whoever installs the theme gets their own there. */
  demo: z.array(z.string().regex(/^[A-Za-z][\w.]{0,120}$/)).max(80).default([]),
});
export type SharedTheme = z.infer<typeof themeSchema>;
export type SharedThemeAsset = SharedTheme["assets"][number];

/** What kind of picture or font this is, by its first bytes; null when it is neither. */
export function assetType(b: Uint8Array): string | null {
  const image = imageType(b);
  if (image) return image;
  const head = Buffer.from(b.subarray(0, 4)).toString("latin1");
  if (head === "wOF2") return "font/woff2";
  if (head === "wOFF") return "font/woff";
  if (head === "OTTO") return "font/otf";
  if (head === "\0\x01\0\0" || head === "true") return "font/ttf";
  const text = Buffer.from(b.subarray(0, 512)).toString("utf8").trimStart().toLowerCase();
  return text.startsWith("<svg") || (text.startsWith("<?xml") && text.includes("<svg")) ? "image/svg+xml" : null;
}

/** What a drawing has no use for in a report. Flawtrail never runs it, but then it shouldn't be there either. */
const ACTIVE_SVG = /<script|<foreignobject|<!entity|\son\w+\s*=|javascript:/i;

/** What the file says it needs. Read before the rest, which a newer Flawtrail may write in a way this one doesn't know. */
const minimum = (json: unknown) => versionSchema.safeParse((json as { minFlawtrail?: unknown } | null)?.minFlawtrail).data;

/** Reads a theme file. With `flawtrail`, the version that is going to use it, one made for a newer Flawtrail is refused. */
export function readTheme(text: string, flawtrail?: string): { theme: SharedTheme; hash: string } {
  if (Buffer.byteLength(text, "utf8") > MAX_THEME_BYTES) throw new PackageError(`A theme can be at most ${MAX_THEME_BYTES / 1024 / 1024} MB.`);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new PackageError("This isn't a theme file: it isn't JSON.");
  }
  const min = minimum(json);
  if (flawtrail && min && !worksIn(flawtrail, min)) throw new PackageError(needsWords(min));
  const r = themeSchema.safeParse(json);
  if (!r.success) throw new PackageError(explainIssue(r.error, "The theme").slice(0, 300));
  const t = r.data;
  for (const [what, names] of [["pictures or fonts", t.assets.map((a) => a.id)], ["components", t.components.map((c) => c.name)]] as const) {
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new PackageError(`Two ${what} are called "${twice}".`);
  }
  for (const a of t.assets) {
    const bytes = Buffer.from(a.data, "base64");
    const type = assetType(bytes);
    if (!type) throw new PackageError(`${a.name} isn't a picture or a font.`);
    if (type.startsWith("font/") && !a.license) throw new PackageError(`The font ${a.name} doesn't say what licence lets others use it.`);
    if (type === "image/svg+xml" && ACTIVE_SVG.test(bytes.toString("utf8"))) throw new PackageError(`${a.name} holds more than a drawing (a script or something like it).`);
  }
  return { theme: t, hash: hashOf(text) };
}

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;

/** The file for a theme. The same content always gives the same bytes. */
export function writeTheme(t: Omit<SharedTheme, "format">): string {
  const by = <T>(list: T[], key: (x: T) => string) => [...list].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return `${JSON.stringify(
    {
      format: THEME_FORMAT, id: t.id, name: t.name, version: t.version, description: t.description, publisher: t.publisher, license: t.license, ...(t.source && { source: t.source }), ...(t.minFlawtrail && { minFlawtrail: t.minFlawtrail }),
      demo: [...t.demo].sort(),
      tokens: sorted(t.tokens),
      components: by(t.components, (c) => c.name).map(sorted),
      assets: by(t.assets, (a) => a.id).map((a) => ({ id: a.id, name: a.name, ...(a.license && { license: a.license }), data: a.data })),
    },
    null,
    1,
  )}\n`;
}
