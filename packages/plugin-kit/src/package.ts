import { createHash } from "node:crypto";
import { z } from "zod";
import { iconProblem } from "./icon.ts";
import { explainIssue, manifestSchema, needsWords, versionSchema, worksIn, type PluginManifest } from "./manifest.ts";

// A plugin travels as one JSON file: the manifest, the backend code, its
// screens, its icon and its README with pictures, readable by anyone who opens
// it. Its SHA-256 is its identity: people approve, trust and withdraw exact
// files, never names or versions.

export const PACKAGE_FORMAT = "flawtrail-plugin/1";
export const MAX_PACKAGE_BYTES = 4 * 1024 * 1024;
export const PACKAGE_ENDING = ".flawtrail-plugin.json";
export const MAX_IMAGE_BYTES = 1024 * 1024;
/** Where a picture is inside the plugin's folder: screenshots/panel.png. Never outside it. */
export const IMAGE_PATH = /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*\.(?:png|jpe?g|webp|gif)$/i;

const view = z.strictObject({ html: z.string().max(512 * 1024), css: z.string().max(512 * 1024), script: z.string().max(2 * 1024 * 1024) });
const packageSchema = z.strictObject({
  format: z.literal(PACKAGE_FORMAT, { error: "This isn't a Flawtrail plugin." }),
  manifest: manifestSchema,
  server: z.string().max(3 * 1024 * 1024),
  views: z.record(z.string(), view),
  readme: z.string().max(100 * 1024).default(""),
  /** Its own icon (icon.ts). Without one, the manifest's Lucide icon is shown. */
  iconSvg: z.string().optional(),
  /** The README's pictures in base64, by the path it uses. They are part of the file, so of what people approve. */
  images: z
    .record(z.string().max(120).regex(IMAGE_PATH), z.base64())
    .refine((i) => Object.keys(i).length <= 20, "A README can show at most 20 pictures.")
    .default({}),
});
export type PluginPackage = z.infer<typeof packageSchema>;
export type PluginView = z.infer<typeof view>;

/** The file isn't a plugin Flawtrail can use, in words for the person who chose it. */
export class PackageError extends Error {}

export const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** What kind of picture this is, by its first bytes; null when it isn't one Flawtrail shows. */
export function imageType(b: Uint8Array): string | null {
  const head = Buffer.from(b.subarray(0, 12)).toString("latin1");
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("GIF8")) return "image/gif";
  return head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : null;
}

/** Whether the plugin has code that runs on the server at all. */
export const hasBackend = (m: PluginManifest) => [m.events, m.schedules, m.checks, m.hooks, m.importers, m.exporters, m.actions, m.panels, m.widgets, m.tools, m.calls, m.settingsCalls].some((l) => l.length > 0);

/** What the file says it needs. Read before the rest, which a newer Flawtrail may write in a way this one doesn't know. */
const minimum = (json: unknown) => versionSchema.safeParse((json as { manifest?: { minFlawtrail?: unknown } } | null)?.manifest?.minFlawtrail).data;

/** Reads a plugin file. With `flawtrail`, the version that is going to run it, one made for a newer Flawtrail is refused. */
export function readPackage(text: string, flawtrail?: string): { package: PluginPackage; hash: string } {
  if (Buffer.byteLength(text, "utf8") > MAX_PACKAGE_BYTES) throw new PackageError(`A plugin can be at most ${MAX_PACKAGE_BYTES / 1024 / 1024} MB.`);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new PackageError("This isn't a plugin file: it isn't JSON.");
  }
  const min = minimum(json);
  if (flawtrail && min && !worksIn(flawtrail, min)) throw new PackageError(needsWords(min));
  const r = packageSchema.safeParse(json);
  if (!r.success) throw new PackageError(explainIssue(r.error, "The plugin").replace(/^The plugin manifest\.?/, "The manifest ").replace(/ +/g, " ").slice(0, 300));
  const p = r.data;
  const views = p.manifest.views.map((v) => v.id).sort();
  if (p.manifest.whiteboards && (p.server.trim() || Object.values(p.views).some(v => v.html || v.css || v.script))) {
    throw new PackageError("Whiteboard screens are rendered by Flawtrail and cannot include code.");
  }
  const given = Object.keys(p.views).sort();
  if (views.join() !== given.join()) throw new PackageError(`The screens in the manifest (${views.join(", ") || "none"}) and in the file (${given.join(", ") || "none"}) aren't the same.`);
  if (hasBackend(p.manifest) && !p.server.trim()) throw new PackageError("The manifest promises backend features, but the file has no backend code.");
  const wrong = p.iconSvg !== undefined && iconProblem(p.iconSvg);
  if (wrong) throw new PackageError(`icon.svg can't be used. ${wrong}`);
  for (const [path, data] of Object.entries(p.images)) {
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > MAX_IMAGE_BYTES) throw new PackageError(`${path} is ${(bytes.length / 1024 / 1024).toFixed(1)} MB. A picture can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
    if (!imageType(bytes)) throw new PackageError(`${path} isn't a PNG, JPEG, WebP or GIF picture.`);
  }
  return { package: p, hash: hashOf(text) };
}

/** The file for a plugin. The same content always gives the same bytes, so anyone can rebuild it and compare. */
export function writePackage(p: { manifest: unknown; server: string; views: Record<string, PluginView>; readme?: string; iconSvg?: string; images?: Record<string, string> }): string {
  const views = Object.fromEntries(Object.keys(p.views).sort().map((k) => [k, { html: p.views[k]!.html, css: p.views[k]!.css, script: p.views[k]!.script }]));
  const images = Object.entries(p.images ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  return `${JSON.stringify({ format: PACKAGE_FORMAT, manifest: p.manifest, server: p.server, views, readme: p.readme ?? "", ...(p.iconSvg && { iconSvg: p.iconSvg }), ...(images.length && { images: Object.fromEntries(images) }) }, null, 1)}\n`;
}
