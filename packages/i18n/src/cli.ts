import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { checkFiles, isLanguage, LOOK_AGAIN, SYNCED } from "./check-files.ts";
import { flatten, percent, progress, type Text } from "./check.ts";
import { findTexts } from "./find.ts";
import { languagesIn, LOCALES, pathOf, readAll, readTexts } from "./files.ts";
import { AREAS, languageInEnglish, languageName, SOURCE } from "./index.ts";
import { apply, addToFiles, plan, readPlans } from "./move.ts";
import { stillOpen, syncLanguage, type Files, type LookAgain } from "./sync.ts";

const HELP = `The languages of Flawtrail, in the folder locales

  pnpm i18n:status            how far each language is
  pnpm i18n:status <code>     what is left to do in one
  pnpm i18n:add <code>        start a language: de, fr, pt-BR
  pnpm i18n:sync              after a change in English: bring every language in line
  pnpm i18n:check             look for mistakes, as every pull request does

For the code, whose texts aren't all in the language files yet

  pnpm i18n:move <file> <area.group>    a plan for moving the texts of one file
  pnpm i18n:move <plan>                 do what the plan says
  pnpm i18n:left                        take the files that are done off the list
`;

const write = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const marksOf = (language: string): LookAgain => {
  const path = join(LOCALES, language, LOOK_AGAIN);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as LookAgain) : {};
};
const several = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const shown = (text: Text) => (typeof text === "string" ? text : Object.entries(text).map(([form, t]) => `${form}: ${t}`).join(" | "));

function sync(): void {
  const { [SOURCE]: english, ...others } = readAll();
  const last: Files = Object.fromEntries(Object.keys(english!).map((area) => [area, readTexts(SYNCED, area) ?? {}]));
  for (const [language, files] of Object.entries(others)) {
    const marked = marksOf(language);
    const r = syncLanguage(language, english!, last, files, marked);
    for (const [area, texts] of Object.entries(r.files)) write(pathOf(language, area), texts);
    const marks = join(LOCALES, language, LOOK_AGAIN);
    if (Object.keys(r.lookAgain).length) write(marks, r.lookAgain);
    else rmSync(marks, { force: true });
    console.log(`${language}: ${several(r.added.length, "text")} added, ${r.removed.length} taken away, ${Object.keys(r.lookAgain).length} to look at again`);
    for (const [key, m] of Object.entries(r.lookAgain)) if (!marked[key]) console.log(`  ${key}\n    English was: ${shown(m.was)}\n    now:         ${shown(textAt(english!, key))}\n    ${language}:${" ".repeat(Math.max(1, 12 - language.length))}${shown(m.translation)}`);
  }
  mkdirSync(join(LOCALES, SYNCED), { recursive: true });
  for (const area of languagesAreas(SYNCED)) if (!english![area]) rmSync(pathOf(SYNCED, area));
  for (const [area, texts] of Object.entries(english!)) write(pathOf(SYNCED, area), texts);
}
const languagesAreas = (folder: string) => Object.keys(AREAS).filter((area) => existsSync(pathOf(folder, area)));
const textAt = (files: Files, key: string): Text => flatten(files[key.split(".", 1)[0]!]!).get(key.slice(key.indexOf(".") + 1)) ?? "";

function add(code: string | undefined): void {
  if (!code || !isLanguage(code)) return fail(`Say which language, by its code: pnpm i18n:add de, or pt-BR where the country matters.`);
  if (existsSync(join(LOCALES, code))) return fail(`${languageInEnglish(code)} is there already: locales/${code}`);
  mkdirSync(join(LOCALES, code));
  sync();
  console.log(`\nlocales/${code} is ready: ${languageInEnglish(code)}, which people will see as "${languageName(code)}".`);
  if ((new Intl.Locale(code) as { getTextInfo?: () => { direction: string } }).getTextInfo?.().direction === "rtl")
    console.log("It is written from right to left. The texts can be translated, but the app isn't laid out for that yet: open an issue first.");
  console.log("docs/TRANSLATING.md says how to go on. reports.json by itself is enough for reports in this language.");
}

function status(only: string | undefined): void {
  const { [SOURCE]: english, ...others } = readAll();
  if (only && !others[only]) return fail(`There is no folder locales/${only}. pnpm i18n:add ${only} makes it.`);
  for (const [language, files] of Object.entries(others)) {
    if (only && only !== language) continue;
    const open = stillOpen(files, english!, marksOf(language));
    const areas = Object.keys(english!).map((area) => ({ area, ...progress(language, flatten(english![area]!), flatten(files[area] ?? {})) }));
    const sum = areas.reduce((a, b) => ({ texts: a.texts + b.texts, translated: a.translated + b.translated }), { texts: 0, translated: 0 });
    console.log(`${languageInEnglish(language)} (${language}): ${percent(sum)}%, ${sum.translated} of ${sum.texts} texts${open.length ? `, ${open.length} to look at again` : ""}`);
    for (const a of areas) if (a.texts) console.log(`  ${`${a.area}.json`.padEnd(16)} ${`${percent(a)}%`.padStart(4)}  ${a.texts - a.translated ? `${a.texts - a.translated} left` : "done"}`);
    if (!only) continue;
    for (const { area } of areas) {
      const theirs = flatten(files[area] ?? {});
      for (const [key, text] of flatten(english![area]!)) if (progress(language, new Map([[key, text]]), theirs).translated === 0) console.log(`  not translated: ${area}.${key}: ${shown(text)}`);
    }
    for (const key of open) console.log(`  look again: ${key}: ${shown(textAt(english!, key))}`);
  }
  if (!Object.keys(others).length) console.log("There is only English. pnpm i18n:add <code> starts another language.");
}

function check(): void {
  const problems = checkFiles();
  if (!problems.length) return console.log(`The texts are in order: ${languagesIn().join(", ")}.`);
  for (const p of problems) console.error(p);
  fail(`\n${several(problems.length, "problem")} in the language files.`);
}

function fail(message: string): void {
  console.error(message);
  process.exitCode = 1;
}

/** Which files still have texts in them. The list is checked by apps/web/test/texts.test.ts. */
const LEFT = join(LOCALES, "../apps/web/texts-left.txt");
function left(): void {
  const lines = readFileSync(LEFT, "utf8").split("\n");
  const kept = lines.filter((line) => !line || line.startsWith("#") || (existsSync(join(LOCALES, "..", line)) && findTexts(readFileSync(join(LOCALES, "..", line), "utf8"), line).length > 0));
  if (kept.length < lines.length) writeFileSync(LEFT, kept.join("\n"));
  console.log(`${several(kept.filter((l) => l && !l.startsWith("#")).length, "file")} left, ${lines.length - kept.length} taken off`);
}

function move(path: string | undefined, group: string | undefined): void {
  if (!path || !existsSync(path)) return fail(path ? `There is no file ${path}.` : "Say which file, and the group its texts go to: pnpm i18n:move apps/web/app/pages/login.vue signin.login");
  const text = readFileSync(path, "utf8");
  const file = relative(join(LOCALES, ".."), resolve(path)).replaceAll("\\", "/");
  if (/\.(?:vue|ts)$/.test(path)) return group ? console.log(plan(file, text, group)) : fail("Say which group the texts go to, such as signin.login.");
  try {
    // All of it is worked out before anything is written.
    const done = readPlans(text).map((p) => ({ ...p, path: join(LOCALES, "..", p.file) })).map((p) => ({ p, ...apply(p, readFileSync(p.path, "utf8")) }));
    addToFiles(done.map((d) => d.texts))();
    for (const { p, source } of done) {
      writeFileSync(p.path, source);
      const rest = findTexts(source, p.file).length;
      console.log(`${p.file}: ${p.rows.size} moved${rest ? `, ${rest} still there` : ""}`);
    }
  } catch (e) {
    return fail((e as Error).message);
  }
  sync();
}

const [command, code, group] = process.argv.slice(2);
if (command === "sync") sync();
else if (command === "add") add(code);
else if (command === "status") status(code);
else if (command === "check") check();
else if (command === "move") move(code, group);
else if (command === "left") left();
else console.log(HELP);
