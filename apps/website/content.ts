import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { posix } from "node:path";
import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import { PLUGIN_PERMISSIONS, type PluginPermission } from "@flawtrail/plugin-kit";
import { pathOf } from "./guides";
import { inRepository } from "./site";

// What happens to a Markdown file of the repository on its way to the website.

const inRoot = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** The newest version that is out. A heading of the changelog that isn't a number is still to come. */
export const RELEASED = /^## (\d+\.\d+\.\d+\S*)/m.exec(readFileSync(inRoot("CHANGELOG.md"), "utf8"))![1]!;

/** The folders with plugins in them. */
export const PLUGIN_IDS = readdirSync(inRoot("plugins"), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(inRoot(`plugins/${d.name}/README.md`))).map((d) => d.name);

/** What AI tools can learn to do with it (ai/flawtrail), as each file says at its start. */
export const SKILLS = readdirSync(inRoot("ai/flawtrail/skills")).map((id) => {
  const file = readFileSync(inRoot(`ai/flawtrail/skills/${id}/SKILL.md`));
  const said = (key: string) => new RegExp(`^${key}: (.+)$`, "m").exec(file.toString())![1]!.trim();
  return { source: "external" as const, type: "skill-md" as const, name: said("name"), description: said("description"), url: `/skills/${id}/SKILL.md`, digest: `sha256:${createHash("sha256").update(file).digest("hex")}` as const };
});

/** A link in a file of the repository, as it should be on the website. */
export function linkFrom(file: string, href: string): string {
  if (/^([a-z]+:|#|\/)/i.test(href)) return href;
  const [to, hash] = href.split("#", 2) as [string, string?];
  let target = posix.join(posix.dirname(file), to);
  // Nuxt Content takes the .md away before we see it.
  if (!existsSync(inRoot(target))) target += ".md";
  if (!existsSync(inRoot(target))) throw new Error(`${file} links to ${href}, which isn't there.`);
  return (pathOf(target) ?? inRepository(target)) + (hash ? `#${hash}` : "");
}

/** So that the page keeps the room before the picture is there. */
export function sizeOf(file: string) {
  const start = readFileSync(inRoot(file)).subarray(0, 30);
  // PNG has its size right at the start, and WebP after the name of its first part, of which there are two kinds here.
  if (file.endsWith(".png")) return { width: start.readUInt32BE(16), height: start.readUInt32BE(20) };
  const kind = start.toString("latin1", 12, 16);
  if (kind === "VP8X") return { width: start.readUIntLE(24, 3) + 1, height: start.readUIntLE(27, 3) + 1 };
  if (kind !== "VP8 ") throw new Error(`${file} is a kind of WebP that this can't measure.`);
  return { width: start.readUInt16LE(26) & 0x3fff, height: start.readUInt16LE(28) & 0x3fff };
}

/**
 * A picture of a plugin travels with the plugin, so it is small, and another one would be another
 * version of the plugin. Here the same screen can be sharper, from scripts/pictures.ts.
 */
function sharper(file: string) {
  const [, id, name] = /^plugins\/([\w-]+)\/screenshots\/([\w-]+)\.png$/.exec(file) ?? [];
  const own = `pictures/plugins/${id}-${name}.webp`;
  return id && existsSync(inRoot(`apps/website/public/${own}`)) ? { src: `/${own}`, ...sizeOf(`apps/website/public/${own}`) } : undefined;
}

/** The text as Nuxt Content keeps it: words, or [tag, attributes, ...what is in it]. */
type Node = string | [string, Record<string, unknown>, ...Node[]];

const versioned = (text: string) => text.replaceAll(/(?<![A-Z_])VERSION(?![A-Z_])/g, RELEASED);
function numbered(node: Node) {
  if (typeof node === "string") return;
  for (let i = 2; i < node.length; i++) {
    const n = node[i] as Node;
    if (typeof n === "string") node[i] = versioned(n);
    else numbered(n);
  }
}

export function adapt(node: Node, file: string) {
  if (typeof node === "string") return;
  const [tag, at, ...inside] = node;
  // The corner of a table with names along two sides. There is nothing in it, so it is no heading.
  if (tag === "th" && !inside.length) node[0] = "td";
  if (tag === "a" && typeof at.href === "string") at.href = linkFrom(file, at.href);
  if (tag === "img" && typeof at.src === "string" && !/^[a-z]+:/i.test(at.src)) {
    const picture = posix.join(posix.dirname(file), at.src);
    const [own, size] = [sharper(picture), sizeOf(picture)];
    // As large as the plugin's own, whatever it is made of.
    if (own) Object.assign(at, { src: own.src, width: size.width, height: Math.round((size.width * own.height) / own.width), dots: own.width });
    else Object.assign(at, { src: linkFrom(file, at.src), ...size, dots: size.width });
  }
  // Commands say VERSION in the repository, where the guides are for more than one. Here they can be copied as they are.
  if (tag === "pre" && typeof at.code === "string") at.code = versioned(at.code);
  if (tag === "pre" || tag === "code") numbered(node);
  for (const n of inside) adapt(n, file);
}

hljs.registerLanguage("typescript", typescript);
/** One function of a file, as it is written there, and its lines as HTML with colours. */
export function functionOf(file: string, name: string) {
  const source = readFileSync(inRoot(file), "utf8").replaceAll("\r\n", "\n");
  const code = new RegExp(`^(?:async )?function ${name}\\(.*?^\\}$`, "ms").exec(source)?.[0];
  if (!code) throw new Error(`${file} has no function ${name}.`);
  return { code, lines: hljs.highlight(code, { language: "typescript" }).value.split("\n") };
}

/** For the hook content:file:afterParse. */
export function finish(content: Record<string, unknown>) {
  const file = String(content.id).replace(/^[^/]+\//, "");
  Object.assign(content, { file, path: pathOf(file) });
  for (const n of (content.body as { value: Node[] }).value) adapt(n, file);
  const id = /^plugins\/([\w-]+)\//.exec(file)?.[1];
  if (!id) return;
  const { name, description, icon, category, version, source, permissions = [], hosts = [] } = JSON.parse(readFileSync(inRoot(`plugins/${id}/plugin.json`), "utf8"));
  Object.assign(content, { name, says: description, icon, category, version, source, hosts, permissions, asks: permissions.map((p: PluginPermission) => PLUGIN_PERMISSIONS[p]), ...(id === "example" && functionOf("plugins/example/src/server.ts", "send")) });
}
