import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { flatten, formsOf, nest, sameText, type Text } from "./check.ts";
import { areasIn, languagesIn, pathOf, readTexts } from "./files.ts";
import { findTexts, type Found } from "./find.ts";
import { SOURCE } from "./index.ts";

// Moves the texts of one file into the language files. First a plan, in words anybody
// can edit: what each text is called, and its translations. Then the same plan applied.
//
//   apps/web/app/pages/login.vue signin.login 12
//   1 title
//     en Sign in
//     nb Logg inn
//
// A name that starts with another area is the whole name, such as app.common.cancel.
// What isn't in the plan stays as it is. Plural forms are divided by |, in the order one | other. A
// line "org = options.orgName" gives a value another name than the one that was found.
// "+ signin.login.locked" instead of a number adds a text that is in the code already,
// for what somebody has rewritten by hand.

/** Texts that stand in many places, to be used again instead of made again. */
const SHARED = ["app", "terms", "ui"];
const FILLER = new Set(["a", "an", "the", "is", "are", "it", "its", "of", "to", "for", "and", "or", "in", "on", "with", "this", "that", "you", "your", "be", "was", "has"]);

/** A name from the first words of a text. */
export function nameFor(text: string): string {
  const words = text.split(" | ").at(-1)!.replace(/\{\{\w+\}\}|<\/?\w+>|['’]/g, "").toLowerCase().match(/[a-z]+/g) ?? [];
  const telling = words.filter((w) => !FILLER.has(w));
  return (telling.length ? telling : words).slice(0, 3).map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join("") || "text";
}

const asText = (language: string, line: string): Text => {
  const forms = line.split(" | ");
  if (forms.length === 1) return line;
  const names = formsOf(language);
  if (names.length !== forms.length) throw new Error(`"${line}" has ${forms.length} plural forms, and ${language} has ${names.length}: ${names.join(" | ")}`);
  return Object.fromEntries(names.map((n, i) => [n, forms[i]!]));
};

export function plan(file: string, source: string, group: string): string {
  const shared = new Map(SHARED.flatMap((area) => [...flatten(readTexts(SOURCE, area) ?? {})].map(([key, text]) => [JSON.stringify(text), `${area}.${key}`] as const)));
  const names = new Map<string, string>();
  const found = findTexts(source, file);
  const rows = found.map((f, i) => {
    let name = shared.get(JSON.stringify(asText(SOURCE, f.text))) ?? names.get(f.text);
    if (!name) {
      const first = nameFor(f.text);
      name = first;
      for (let n = 2; [...names.values()].includes(name); n++) name = `${first}${n}`;
      names.set(f.text, name);
    }
    return [
      `${i + 1} ${name}`,
      `  en ${f.text}`,
      ...Object.entries(f.values).map(([value, is]) => `  ${value} = ${is.replace(/\s+/g, " ")}`),
      ...Object.entries(f.slots).map(([slot, is]) => `  # <${slot}> is ${is.replace(/\s+/g, " ")}`),
      ...(f.byHand ? [`  # line ${f.line}, by hand: ${f.byHand}`] : f.look ? [`  # line ${f.line}: ${f.look}`] : []),
    ].join("\n");
  });
  return `${file} ${group} ${found.length}\n${rows.join("\n")}\n`;
}

interface Row {
  key: string;
  texts: Record<string, string>;
  /** The new names of values, by their code. */
  values: Record<string, string>;
}
export interface Plan {
  file: string;
  count: number;
  rows: Map<number, Row>;
  /** Texts that are in the code already. */
  added: Row[];
}
/** A plan as somebody left it. There can be one after another in a file. */
export function readPlans(text: string): Plan[] {
  const plans: Plan[] = [];
  const areas = new Set(areasIn());
  let group = "";
  let row: Row | undefined;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const wrong = (what: string) => new Error(`Line ${i + 1} of the plan: ${what}`);
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const head = /^(\S+\.(?:vue|ts)) (\S+) (\d+)$/.exec(line);
    const text = /^(\d+|\+) (\S+)$/.exec(line);
    const more = /^\s+([a-zA-Z][\w-]*) (= )?(.+)$/.exec(line);
    if (head) {
      plans.push({ file: head[1]!, count: Number(head[3]), rows: new Map(), added: [] });
      group = head[2]!;
    } else if (!plans.length) throw wrong("it starts with a file, the group its texts go to, and how many there are");
    else if (text) {
      row = { key: areas.has(text[2]!.split(".", 1)[0]!) && text[2]!.includes(".") ? text[2]! : `${group}.${text[2]}`, texts: {}, values: {} };
      if (text[1] === "+") {
        plans.at(-1)!.added.push(row);
        continue;
      }
      if (plans.at(-1)!.rows.has(Number(text[1]))) throw wrong(`number ${text[1]} is there twice`);
      plans.at(-1)!.rows.set(Number(text[1]), row);
    } else if (more && row) {
      if (more[2]) row.values[more[3]!.trim()] = more[1]!;
      else row.texts[more[1]!] = more[3]!.trim();
    } else throw wrong(`"${line.trim()}" isn't a number with a name, a language with a text, or a value`);
  }
  return plans;
}

const quoted = (key: string, quote: string) => `${quote}${key}${quote}`;
const object = (values: [string, string][]) => `{ ${values.map(([name, is]) => (name === is ? name : `${name}: ${is}`)).join(", ")} }`;

/** What stands in the code afterwards. */
function written(f: Found, key: string, values: [string, string][], source: string, file: string): string {
  if (f.byHand) throw new Error(`Line ${f.line} can't be moved with a plan: ${f.byHand}.`);
  if (f.error) {
    if (!key.startsWith("errors.")) throw new Error(`${key}: what the server refuses with goes to the area errors.`);
    return `${f.error.throws ? "throw " : ""}sayError(${f.error.status}, "${key.slice("errors.".length)}"${values.length ? `, ${object(values)}` : ""})`;
  }
  const call = (quote: string) => `$t(${quoted(key, quote)}${values.length ? `, ${object(values)}` : ""})`;
  if (f.kind === "attribute") return `:${f.attribute}="${call("'")}"`;
  if (f.kind === "string") return call('"');
  if (f.kind === "inTemplate") {
    const before = source.slice(0, f.start);
    return call(before.lastIndexOf("{{") > before.lastIndexOf('="') ? '"' : "'");
  }
  const slots = Object.entries(f.slots);
  if (slots.length && file.startsWith("packages/")) throw new Error(`Line ${f.line} has something else in the middle of the text, and TextParts is only in the web app. Take it by hand.`);
  if (!slots.length) return `{{ ${call('"')} }}`;
  const given = values.length ? ` :values="${object(values).replaceAll('"', "'")}"` : "";
  return `<TextParts text="${key}"${given}>${slots.map(([name, is]) => `<template #${name}${is.includes("{{ text }}") ? `="{ text }"` : ""}>${is}</template>`).join("")}</TextParts>`;
}

/** The app has $t everywhere. The packages, which other apps use too, get it from here. */
const SAY = 'import { $t } from "@flawtrail/i18n/say";';
function imported(file: string, source: string): string {
  if (!file.startsWith("packages/") || !/(?<![\w.])\$t\(/.test(source) || source.includes("@flawtrail/i18n/say")) return source;
  if (!file.endsWith(".vue")) return `${SAY}\n${source}`;
  if (!source.includes("<script setup")) return `<script setup lang="ts">\n${SAY}\n</script>\n\n${source}`;
  return source.replace(/<script setup[^>]*>\n/, (tag) => `${tag}${SAY}\n`);
}

/** The file with its texts replaced, and the texts that go to the languages: `{ nb: { "signin.login.title": "Logg inn" } }`. */
export function apply(p: Plan, source: string): { source: string; texts: Record<string, Record<string, Text>> } {
  const found = findTexts(source, p.file);
  if (found.length !== p.count) throw new Error(`${p.file} has ${found.length} texts now, and the plan was made for ${p.count}. Make it again.`);
  const texts: Record<string, Record<string, Text>> = {};
  const edits: { from: number; to: number; code: string }[] = [];
  for (const [number, row] of [...p.rows].sort((a, b) => a[0] - b[0])) {
    const f = found[number - 1];
    if (!f) throw new Error(`${p.file} has no text number ${number}.`);
    const values = Object.entries(f.values).map(([name, is]): [string, string] => [row.values[is.replace(/\s+/g, " ")] ?? name, is]);
    const english = row.texts[SOURCE] ?? Object.entries(f.values).reduce((t, [name, is]) => t.replaceAll(`{{${name}}}`, `{{${row.values[is.replace(/\s+/g, " ")] ?? name}}}`), f.text);
    for (const [language, text] of Object.entries({ ...row.texts, [SOURCE]: english })) (texts[language] ??= {})[row.key] = asText(language, text);
    edits.push({ from: f.start, to: f.end, code: written(f, row.key, values.filter(([name]) => english.includes(`{{${name}}}`) || name === "count"), source, p.file) });
  }
  for (const row of p.added) {
    if (!row.texts[SOURCE]) throw new Error(`${row.key} has no English text in the plan.`);
    for (const [language, text] of Object.entries(row.texts)) (texts[language] ??= {})[row.key] = asText(language, text);
  }
  return { source: imported(p.file, edits.reduceRight((code, e) => code.slice(0, e.from) + e.code + code.slice(e.to), source)), texts };
}

/** Puts them into the language files. A name that is taken by another text is a mistake. Gives back what writes them, so that nothing is written before all is well. */
export function addToFiles(lists: Record<string, Record<string, Text>>[]): () => void {
  const known = new Set(languagesIn());
  const files = new Map<string, Map<string, Text>>();
  for (const [language, list] of lists.flatMap((texts) => Object.entries(texts))) {
    if (!known.has(language)) throw new Error(`There is no language ${language}. Start it with: pnpm i18n:add ${language}`);
    for (const [key, text] of Object.entries(list)) {
      const area = key.slice(0, key.indexOf("."));
      if (!areasIn().includes(area)) throw new Error(`${key}: there is no area ${area}. A new one gets a file locales/en/${area}.json with {} in it, and two lines in packages/i18n/src/areas.ts.`);
      const path = pathOf(language, area);
      const flat = files.get(path) ?? flatten(existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as never) : {});
      files.set(path, flat);
      const name = key.slice(area.length + 1);
      const there = flat.get(name);
      if (language === SOURCE && there !== undefined && !sameText(there, text)) throw new Error(`${key} is there already, and says ${JSON.stringify(there)} instead of ${JSON.stringify(text)}.`);
      flat.set(name, text);
    }
  }
  return () => files.forEach((flat, path) => writeFileSync(path, `${JSON.stringify(nest(flat), null, 2)}\n`));
}
