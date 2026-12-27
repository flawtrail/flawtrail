import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import { iconProblem } from "./icon.ts";
import { explainIssue, PLUGIN_ID, versionSchema } from "./manifest.ts";
import { PackageError, readPackage } from "./package.ts";
import { readTheme, THEME_ENDING } from "./theme.ts";

// The marketplace is one signed list of plugins and report themes. Trust is
// given to an exact file (its SHA-256), and the signature covers the whole
// list, so nobody between the list's keeper and Flawtrail can add something,
// change what it is trusted for, or hide that it was withdrawn.

export const CATALOG_FORMAT = "flawtrail-catalog/1";
export const MAX_CATALOG_BYTES = 5 * 1024 * 1024;

/**
 * The list that every Flawtrail reads unless somebody chose another one, or
 * none. Whoever has the secret half of a key here decides what all of them are
 * offered, so a key only changes in a release (docs/RELEASING.md).
 */
export const PUBLIC_CATALOG = {
  url: "https://raw.githubusercontent.com/flawtrail/plugins/main/catalog.json",
  /** Where people can look at it. */
  home: "https://github.com/flawtrail/plugins",
  keys: ["MCowBQYDK2VwAyEAFX1J400G7DaKXNApSh07wICBjglIXdPom/ZMxinXre4="],
};

export { TRUST_LEVELS, trustInfo, type InstalledTrust, type Trust } from "./trust.ts";

const date = z.iso.datetime();
const release = z.object({
  version: z.string().max(80),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
  /** Where the file is, relative to the list. */
  file: z.string().max(500),
  trust: z.enum(["official", "reviewed", "unreviewed"]),
  published: date,
  notes: z.string().max(5000).default(""),
  /** The oldest Flawtrail it works in. An older one says so, and doesn't fetch the file. */
  minFlawtrail: versionSchema.optional(),
  /** Set when the version turned out to be harmful: Flawtrail stops a plugin, and warns about a theme. */
  withdrawn: z.object({ at: date, reason: z.string().min(1).max(500) }).optional(),
});
const pluginRelease = release.extend({
  /** What it asks for, to show before the file is fetched. The file's own manifest decides. */
  permissions: z.array(z.string().max(60)).max(40).default([]),
  hosts: z.array(z.string().max(300)).max(40).default([]),
  api: z.number().int(),
});
const about = z.object({
  id: z.string().max(40).regex(PLUGIN_ID),
  name: z.string().min(1).max(60),
  description: z.string().max(300),
  publisher: z.string().min(1).max(80),
  license: z.string().max(60).default(""),
  source: z.string().max(300).default(""),
});
const entry = about.extend({
  icon: z.string().max(40).default("blocks"),
  /** The plugin's own icon, to show before the file is fetched. One that isn't fit to show is left out: the rest of the list still counts. */
  iconSvg: z.string().default("").transform((svg) => (svg && iconProblem(svg) ? "" : svg)),
  category: z.string().max(40).default("other"),
  /** Newest first. */
  versions: z.array(pluginRelease).min(1).max(200),
});
const themeEntry = about.extend({ versions: z.array(release).min(1).max(200) });
export const catalogSchema = z
  .object({
    format: z.literal(CATALOG_FORMAT),
    name: z.string().min(1).max(80),
    /** Goes up with every change, so an old list can't be passed off as the current one. */
    sequence: z.int32().positive(),
    issued: date,
    /** After this the list is too old to install from. */
    expires: date,
    plugins: z.array(entry).max(5000).default([]),
    themes: z.array(themeEntry).max(5000).default([]),
  })
  .refine((c) => new Set(c.plugins.map((p) => p.id)).size === c.plugins.length, "A plugin is listed twice.")
  .refine((c) => new Set(c.themes.map((p) => p.id)).size === c.themes.length, "A theme is listed twice.");
export type Catalog = z.infer<typeof catalogSchema>;
export type CatalogEntry = Catalog["plugins"][number];
export type CatalogVersion = CatalogEntry["versions"][number];
export type CatalogTheme = Catalog["themes"][number];
export type CatalogThemeVersion = CatalogTheme["versions"][number];

export class CatalogError extends Error {}

export function parseCatalog(text: string): Catalog {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CatalogError("The list isn't valid JSON.");
  }
  const r = catalogSchema.safeParse(json);
  if (!r.success) throw new CatalogError(explainIssue(r.error, "The list").slice(0, 300));
  return r.data;
}

// ── Signatures: Ed25519 over the exact bytes of the list ──

/** Signed together with the list, so a signature can't be used for anything else. */
const message = (text: string) => Buffer.from(`${CATALOG_FORMAT}\n${text}`, "utf8");
const signaturesSchema = z.array(z.object({ key: z.string().max(40), signature: z.string().max(200) })).min(1).max(5);

export const keyId = (publicKey: string) => createHash("sha256").update(Buffer.from(publicKey, "base64")).digest("hex").slice(0, 16);

export function newSigningKey(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"), privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
}

export function signCatalog(text: string, privateKeyPem: string): string {
  parseCatalog(text);
  const key = createPrivateKey(privateKeyPem);
  const publicKey = createPublicKey(key as unknown as Parameters<typeof createPublicKey>[0]).export({ type: "spki", format: "der" }).toString("base64");
  return `${JSON.stringify([{ key: keyId(publicKey), signature: sign(null, message(text), key).toString("base64") }])}\n`;
}

function readKey(publicKey: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

/**
 * The list, when one of these keys signed exactly these bytes. `lastSequence`
 * is the newest list seen so far: anything older is refused.
 */
export function openCatalog(text: string, signatures: string, publicKeys: readonly string[], lastSequence = 0): Catalog {
  let given: z.infer<typeof signaturesSchema>;
  try {
    given = signaturesSchema.parse(JSON.parse(signatures));
  } catch {
    throw new CatalogError("The list isn't signed.");
  }
  const trusted = new Map(publicKeys.map((k) => [keyId(k), readKey(k)]));
  const good = given.some((s) => {
    const key = trusted.get(s.key);
    return !!key && verify(null, message(text), key, Buffer.from(s.signature, "base64"));
  });
  if (!good) throw new CatalogError("The list isn't signed by a key this installation trusts.");
  const catalog = parseCatalog(text);
  if (catalog.sequence < lastSequence) throw new CatalogError("The list is older than the one Flawtrail already has.");
  return catalog;
}

export const isExpired = (c: Pick<Catalog, "expires">, now = Date.now()) => Date.parse(c.expires) <= now;

/** What a file says it is. Throws PackageError when it is neither a plugin nor a theme. */
function identify(kind: "plugins" | "themes", text: string) {
  if (kind === "themes") {
    const { theme, hash } = readTheme(text);
    return { id: theme.id, version: theme.version, publisher: theme.publisher, minFlawtrail: theme.minFlawtrail, hash, asks: null };
  }
  const { package: p, hash } = readPackage(text);
  return { id: p.manifest.id, version: p.manifest.version, publisher: p.manifest.publisher, minFlawtrail: p.manifest.minFlawtrail, hash, asks: p.manifest };
}
const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();

/**
 * What is wrong with a list, for whoever keeps it and for a check on pull
 * requests: every entry has to say what its file says, and compared with the
 * list `before`, nothing people already approved may change or disappear.
 * A theme that isn't listed yet is fine when its file is: whoever designs
 * themes sends the file, and the keeper lists it. Reads the files only; no
 * code in them runs.
 */
export function catalogProblems(c: Catalog, files: ReadonlyMap<string, string>, before?: Catalog): string[] {
  const problems: string[] = [];
  const listed = new Set<string>();
  const read = (kind: "plugins" | "themes", name: string, text: string) => {
    try {
      return identify(kind, text);
    } catch (e) {
      if (!(e instanceof PackageError)) throw e;
      problems.push(`${name}: ${e.message}`);
      return null;
    }
  };
  for (const kind of ["plugins", "themes"] as const) {
    for (const p of c[kind]) {
      for (const v of p.versions as (CatalogVersion | CatalogThemeVersion)[]) {
        const name = `${p.id} ${v.version}`;
        listed.add(v.file);
        const text = files.get(v.file);
        if (text === undefined) {
          problems.push(`${name}: ${v.file} is missing.`);
          continue;
        }
        const file = read(kind, name, text);
        if (!file) continue;
        if (file.hash !== v.sha256) problems.push(`${name}: the file has another SHA-256 than the list.`);
        if (file.id !== p.id || file.version !== v.version) problems.push(`${name}: the file is ${file.id} ${file.version}.`);
        if (Buffer.byteLength(text) !== v.size) problems.push(`${name}: the size is wrong.`);
        if (file.asks && "permissions" in v && !(same(file.asks.permissions, v.permissions) && same(file.asks.hosts, v.hosts))) problems.push(`${name}: the list shows other permissions or hosts than the file asks for.`);
        if (file.minFlawtrail !== v.minFlawtrail) problems.push(`${name}: the list and the file don't say the same about which Flawtrail it needs.`);
      }
    }
    for (const p of before?.[kind] ?? []) {
      const by = c[kind].find((x) => x.id === p.id)?.publisher ?? p.publisher;
      if (by !== p.publisher) problems.push(`${p.id} is by ${by} now, and was by ${p.publisher}. Everyone who has it is offered the new versions, so make sure they agreed.`);
      for (const v of p.versions) {
        const now = c[kind].find((x) => x.id === p.id)?.versions.find((x) => x.version === v.version);
        if (!now) problems.push(`${p.id} ${v.version} was taken out. Withdraw a version instead, so Flawtrail stops it.`);
        else if (now.sha256 !== v.sha256) problems.push(`${p.id} ${v.version} has other contents than before. Anything changed needs a new version.`);
        else if (v.withdrawn && !now.withdrawn) problems.push(`${p.id} ${v.version} was withdrawn and can't come back. Publish a new version.`);
      }
    }
  }
  for (const [file, text] of files) {
    if (listed.has(file)) continue;
    if (!file.endsWith(THEME_ENDING)) problems.push(`${file} isn't in the list.`);
    else {
      const t = read("themes", file, text);
      if (!t) continue;
      const known = c.themes.find((x) => x.id === t.id);
      if (known && known.publisher !== t.publisher) problems.push(`${file}: "${t.id}" belongs to ${known.publisher}. Choose another short id.`);
      else if (known?.versions.some((v) => v.version === t.version)) problems.push(`${file}: ${t.id} ${t.version} is listed already, with another file. Raise the version.`);
    }
  }
  if (before && c.sequence < before.sequence) problems.push("The list is older than the one before.");
  return problems;
}

/** Themes that wait for the keeper to list them. */
export const unlistedThemes = (c: Catalog, files: ReadonlyMap<string, string>) => [...files.keys()].filter((f) => f.endsWith(THEME_ENDING) && !c.themes.some((t) => t.versions.some((v) => v.file === f)));
