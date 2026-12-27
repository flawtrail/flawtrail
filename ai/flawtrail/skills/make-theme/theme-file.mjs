// Turns a folder with a Flawtrail report theme into the one file that
// Settings → Report themes → Import takes, and such a file into a folder:
//
//   node theme-file.mjs pack <folder>            for your own Flawtrail: its name and logo stay
//   node theme-file.mjs pack <folder> --share    for others, as in the public list
//   node theme-file.mjs open <file> <new folder>
//
// Nothing to install. The folder is as those in themes/ of the Flawtrail source.
// Whether the values and templates work is for Flawtrail to say.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

class Problem extends Error {}
const FILES = /^(?:theme\.json|settings\.json|styles\.css|CHANGELOG\.md|README\.md|templates\/[a-z][a-z0-9-]*\.vue|components\/[a-z][a-z0-9-]*\/(?:component\.json|template\.vue|styles\.css)|assets\/[^/]+)$/;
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

function pack(folder, share) {
  const files = new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const path = join(f.parentPath, f.name);
    return [path.slice(join(folder, "/").length).replaceAll("\\", "/"), path];
  }));
  for (const name of files.keys()) if (!FILES.test(name)) throw new Problem(`${name} isn't a file a theme has.`);
  const text = (name) => (files.has(name) ? readFileSync(files.get(name), "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n") : "");
  const json = (name) => {
    try {
      return JSON.parse(text(name));
    } catch (e) {
      throw new Problem(files.has(name) ? `${name} isn't valid JSON: ${e.message}` : `${name} is missing.`);
    }
  };
  const { values, assets: listed = [], demo = [], ...about } = json("theme.json");
  for (const key of ["id", "name", "version", "description", "publisher", "license"]) if (typeof about[key] !== "string" || !about[key].trim()) throw new Problem(`theme.json doesn't say its ${key}.`);
  if (!NAME.test(about.id)) throw new Problem("The id in theme.json can have small letters, digits and dashes.");
  if (!values || typeof values !== "object") throw new Problem('theme.json has no "values".');
  if ("code" in values) throw new Problem("The templates go in templates/, not in theme.json.");

  const names = [...files.keys()];
  const templates = Object.fromEntries(names.filter((n) => n.startsWith("templates/")).map((n) => [n.slice(10, -4), text(n)]));
  if (!Object.keys(templates).length && (files.has("styles.css") || files.has("settings.json"))) throw new Problem("styles.css and settings.json only work with a template. The smallest is a templates/document.vue.");
  const code = Object.keys(templates).length ? { format: "flawtrail-theme-code@1", templates, styles: text("styles.css"), settings: files.has("settings.json") ? json("settings.json") : { groups: [] } } : null;
  const components = [...new Set(names.filter((n) => n.startsWith("components/")).map((n) => n.split("/")[1]))].map((name) => ({ ...json(`components/${name}/component.json`), name, template: text(`components/${name}/template.vue`), css: text(`components/${name}/styles.css`) }));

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
  const assets = (file.assets ?? []).map((a, i) => {
    const bytes = Buffer.from(String(a.data), "base64");
    const ending = { "image/svg+xml": "svg", "image/jpeg": "jpg" }[typeOf(bytes)] ?? typeOf(bytes)?.split("/")[1];
    if (!ending) throw new Problem("Something in it is neither a picture nor a font.");
    write(`assets/${i + 1}.${ending}`, bytes);
    return { id: a.id, name: a.name, file: `assets/${i + 1}.${ending}`, license: a.license };
  });
  const id = file.id ?? (String(file.name).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40) || "my-theme");
  write("theme.json", show({ id, name: file.name, version: file.version ?? "1.0.0", description: file.description || "A report theme.", publisher: file.publisher ?? "Us", license: file.license ?? "Ours", source: file.source, minFlawtrail: file.minFlawtrail, demo: file.demo, values, assets }));
  if (code) {
    for (const [name, template] of Object.entries(code.templates ?? {})) write(`templates/${name}.vue`, String(template));
    write("styles.css", String(code.styles ?? ""));
    write("settings.json", show(code.settings ?? { groups: [] }));
  }
  for (const { name, template, css, ...about } of file.components ?? []) {
    write(`components/${name}/component.json`, show(about));
    write(`components/${name}/template.vue`, String(template));
    if (css) write(`components/${name}/styles.css`, String(css));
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
