// Turns a folder with a Flawtrail report theme into the one file that
// Settings → Report themes → Import takes, and such a file into a folder:
//
//   node theme-file.mjs pack <folder>            for your own Flawtrail: its name and logo stay
//   node theme-file.mjs pack <folder> --share    for others, as in the public list
//   node theme-file.mjs open <file> <new folder>
//
// Nothing to install. The folder is as those in themes/ of the Flawtrail source.
// Whether the values and templates work is for Flawtrail to say, or for
// flawtrail-theme check, which packs and opens as well.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

class Problem extends Error {}
const FILES = /^(?:theme\.json|settings\.json|styles\.css|CHANGELOG\.md|README\.md|templates\/[a-z][a-z0-9-]*(?:\.docx)?\.vue|components\/[a-z][a-z0-9-]*(?:(?:\.docx)?\.vue|\.json|\/(?:component\.json|template\.vue|styles\.css))|assets\/[^./\\:*?"<>|\0-\x1f][^/\\:*?"<>|\0-\x1f]*)$/;
/** What an operating system or an editor leaves behind. */
const JUNK = /(?:^|\/)(?:\.[^/]+|Thumbs\.db|desktop\.ini)(?:\/|$)/i;
const NAME = /^[a-z][a-z0-9-]{0,40}$/;
const show = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** What a picture or font is, by its first bytes. */
function typeOf(bytes) {
  const [hex, latin] = [bytes.toString("hex", 0, 4), bytes.toString("latin1", 0, 12)];
  const known = { "89504e47": "image/png", "47494638": "image/gif", "774f4632": "font/woff2", "774f4646": "font/woff", "4f54544f": "font/otf", "00010000": "font/ttf", "74727565": "font/ttf" }[hex];
  if (known) return known;
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (latin.startsWith("RIFF") && latin.endsWith("WEBP")) return "image/webp";
  return /^\s*(?:<\?xml[\s\S]{0,400})?[\s\S]{0,400}<svg/i.test(bytes.toString("utf8", 0, 900)) ? "image/svg+xml" : null;
}

/** The CSS of a component is in a <style> at the end of its file. */
function readComponent(file) {
  const body = file.trimEnd();
  const inside = body.endsWith("</style>") ? body.slice(0, -8) : "";
  const open = [...inside.matchAll(/<style(?: scoped)?>/g)].find((m) => m.index > inside.lastIndexOf("</style>"));
  return open ? { template: inside.slice(0, open.index).replace(/\n$/, ""), css: inside.slice(open.index + open[0].length).replace(/^\n|\n$/g, "") } : { template: file, css: "" };
}

/** What came with this version of Flawtrail. An older one has to say that it is too old, and not that the theme is wrong. */
const COMPONENTS_SINCE = "0.1.0-beta.19";
const NEW_THERE = /\b(?:sin|cos|clamp|arc|point|groupBy|severityCounts|contrast|fitSize|builtin)\s*\(|\bPI\b|\boutput\s*\.\s*format\b|\bsections?\b.{0,200}\.role\b/;
function needs({ templates, styles, components } = { templates: {}, styles: "" }) {
  const expressions = (text) => [...text.split("{{").slice(1).map((part) => part.split("}}", 1)[0]), ...Array.from(text.matchAll(/\s(?::|v-)[\w.:-]*=(?:"([^"]*)"|'([^']*)')/g), (m) => m[1] ?? m[2] ?? "")];
  const isNew = (text) => /<report-body\s[^<>]*\brole\b/.test(text) || expressions(text).some((e) => NEW_THERE.test(e));
  return components || Object.keys(templates).some((n) => n.endsWith(".docx")) || [...Object.values(templates), styles].some(isNew) ? COMPONENTS_SINCE : undefined;
}
/** Whether version `a` is newer than `b`: 0.2.0 than 0.1.0, and 0.1.0 than 0.1.0-beta.19. */
function isNewer(a, b) {
  const [[x, preX = ""], [y, preY = ""]] = [a, b].map((v) => v.split(/-(.*)/));
  const by = x.localeCompare(y, "en", { numeric: true });
  return by ? by > 0 : !preX || !preY ? !preX && !!preY : preX.localeCompare(preY, "en", { numeric: true }) > 0;
}

function pack(folder, share) {
  const files = new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const path = join(f.parentPath, f.name);
    return [path.slice(join(folder, "/").length).replaceAll("\\", "/"), path];
  }).filter(([name]) => !JUNK.test(name)));
  for (const name of files.keys()) if (!FILES.test(name)) throw new Problem(`${name} isn't a file a theme has.`);
  const text = (name) => (files.has(name) ? readFileSync(files.get(name), "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n") : "");
  const json = (name) => {
    try {
      const { $schema: _, ...said } = JSON.parse(text(name));
      return said;
    } catch (e) {
      throw new Problem(files.has(name) ? `${name} isn't valid JSON: ${e.message}` : `${name} is missing.`);
    }
  };
  const { values, assets: listed = [], demo = [], ...about } = json("theme.json");
  for (const key of ["id", "name", "version", "description", "publisher", "license"]) if (typeof about[key] !== "string" || !about[key].trim()) throw new Problem(`theme.json doesn't say its ${key}.`);
  if (!NAME.test(about.id)) throw new Problem("The id in theme.json can have small letters, digits and dashes.");
  if (!values || typeof values !== "object") throw new Problem('theme.json has no "values".');
  if ("code" in values) throw new Problem("The code of a theme goes in templates/, components/, styles.css and settings.json, not in theme.json.");

  const names = [...files.keys()];
  const templates = Object.fromEntries(names.filter((n) => n.startsWith("templates/")).map((n) => [n.slice(10, -4), text(n)]));
  const own = {};
  for (const n of names.filter((n) => /^components\/[^/]+$/.test(n))) {
    const name = n.slice(11).split(".")[0];
    const c = (own[name] ??= { template: "", css: "" });
    if (n.endsWith(".docx.vue")) c.docx = text(n);
    else if (n.endsWith(".vue")) Object.assign(c, readComponent(text(n)));
    else {
      const { properties, ...said } = json(n);
      const taken = ["args", "template", "css", "docx"].find((k) => k in said);
      if (taken) throw new Problem(taken === "args" ? `${n}: what a report can set goes in "properties".` : `${n}: "${taken}" goes in a .vue file of its own.`);
      Object.assign(c, said, properties !== undefined && { args: properties });
    }
  }
  const hasOwn = Object.keys(own).length > 0;
  const code = Object.keys(templates).length || hasOwn || text("styles.css") || files.has("settings.json")
    ? { format: "flawtrail-theme-code@1", templates, styles: text("styles.css"), settings: files.has("settings.json") ? json("settings.json") : { groups: [] }, ...(hasOwn && { components: own }) }
    : null;
  const library = [...new Set(names.filter((n) => /^components\/[^/]+\//.test(n)).map((n) => n.split("/")[1]))];
  const components = library.map((name) => ({ ...json(`components/${name}/component.json`), name, template: text(`components/${name}/template.vue`), css: text(`components/${name}/styles.css`) }));

  // Flawtrail leaves out a picture nobody uses, and a use of one that isn't there, without a word.
  const used = new Set();
  JSON.stringify(values, (_, v) => (typeof v === "string" && used.add(v), v));
  const assets = listed.map(({ id, name, file, license }) => {
    if (!files.has(file)) throw new Problem(`${file} is in theme.json, but not in the folder.`);
    if (!used.has(id)) throw new Problem(`Nothing in "values" uses the picture or font "${id}".`);
    const bytes = readFileSync(files.get(file));
    const mime = typeOf(bytes);
    if (!mime) throw new Problem(`${file} isn't a picture or font that Flawtrail can use. It takes SVG, PNG, JPEG, WebP and GIF, and WOFF2, WOFF, TTF and OTF.`);
    return { id, name, mime, license, data: bytes.toString("base64") };
  });
  const loose = names.find((n) => n.startsWith("assets/") && !listed.some((a) => a.file === n));
  if (loose) throw new Problem(`${loose} isn't in the list of assets in theme.json.`);
  JSON.stringify(values, (key, v) => {
    if (key === "assetId" && !assets.some((a) => a.id === v)) throw new Problem(`"values" uses "${v}", which isn't in the list of assets in theme.json.`);
    return v;
  });

  const tokens = { ...values, ...(code && { code }) };
  const least = needs(code ?? undefined);
  if (least && !(about.minFlawtrail && isNewer(about.minFlawtrail, least))) about.minFlawtrail = least;
  const file = share
    ? { format: "report-theme/1", ...about, demo, tokens, components, assets: assets.map(({ mime: _, ...a }) => a) }
    : { format: "flawtrail-theme", formatVersion: 1, name: about.name, description: about.description, exportedAt: new Date().toISOString(), tokens, components, assets: assets.map(({ license: _, ...a }) => a) };
  const to = join(dirname(resolve(folder)), share ? `${about.id}-${about.version}.report-theme.json` : `${about.id}.flawtrail-theme.json`);
  writeFileSync(to, show(file));
  return to;
}

function open(from, folder) {
  let file;
  try {
    file = JSON.parse(readFileSync(from, "utf8"));
  } catch (e) {
    if (e.code) throw e;
  }
  if (!["report-theme/1", "flawtrail-theme"].includes(file?.format) || typeof file.tokens !== "object") throw new Problem("This isn't a theme file.");
  mkdirSync(folder, { recursive: true });
  if (readdirSync(folder).length) throw new Problem(`${folder} isn't empty. Choose a new folder.`);
  const write = (name, content) => {
    if (!FILES.test(name)) throw new Problem(`There is a part in it with a name a theme can't have: ${name.slice(0, 60)}`);
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content, { flag: "wx" });
  };
  const { code, ...values } = file.tokens;
  const assets = (file.assets ?? []).map((a) => {
    const bytes = Buffer.from(String(a.data), "base64");
    const ending = { "image/svg+xml": "svg", "image/jpeg": "jpg" }[typeOf(bytes)] ?? typeOf(bytes)?.split("/")[1];
    if (!ending) throw new Problem("Something in it is neither a picture nor a font.");
    write(`assets/${a.id}.${ending}`, bytes);
    return { id: a.id, name: a.name, file: `assets/${a.id}.${ending}`, license: a.license };
  });
  const { name, description, license, source, minFlawtrail } = file;
  const id = file.id ?? (String(file.name).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40) || "my-theme");
  write("theme.json", show({ id, name, version: file.version ?? "1.0.0", description: description || "A report theme.", publisher: file.publisher ?? "Us", license: license ?? "Ours", source, minFlawtrail, demo: file.demo?.length ? file.demo : undefined, values, assets: assets.length ? assets : undefined }));
  if (code) {
    for (const [name, template] of Object.entries(code.templates ?? {})) write(`templates/${name}.vue`, String(template));
    for (const [n, { template, css, docx, args: properties, ...said }] of Object.entries(code.components ?? {})) {
      write(`components/${n}.vue`, css ? `${template}\n<style>\n${css}\n</style>\n` : String(template));
      if (docx !== undefined) write(`components/${n}.docx.vue`, String(docx));
      if (properties !== undefined || Object.keys(said).length) write(`components/${n}.json`, show({ ...said, properties }));
    }
    if (code.styles) write("styles.css", String(code.styles));
    write("settings.json", show(code.settings ?? { groups: [] }));
  }
  for (const { name: n, template, css, ...said } of file.components ?? []) {
    write(`components/${n}/component.json`, show(said));
    write(`components/${n}/template.vue`, String(template));
    if (css) write(`components/${n}/styles.css`, String(css));
  }
  return folder;
}

try {
  const [what, from, to] = process.argv.slice(2);
  if (what === "pack" && from) console.log(pack(from, to === "--share"));
  else if (what === "open" && from && to) console.log(open(from, resolve(to)));
  else throw new Problem("Say what to do: pack <folder> [--share], or open <file> <new folder>.");
} catch (e) {
  console.error(e instanceof Problem ? e.message : e?.code === "ENOENT" ? `There is no ${e.path}.` : `That didn't work: ${e?.message}`);
  process.exitCode = 1;
}
