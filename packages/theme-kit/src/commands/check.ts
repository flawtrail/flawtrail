import { DEMO, findMentions, SAMPLE_SIZES, themeCodeFiles } from "@flawtrail/core";
import { hashOf } from "@flawtrail/plugin-kit/package";
import { writeTheme } from "@flawtrail/plugin-kit/theme";
import type { Command } from "../cli";
import { maker } from "../files";
import type { FindingKind } from "../finding";
import { choiceOf, SAMPLE_LANGS, type Choice } from "../report";
import { readReportFile } from "../report-file";
import { place, plural, say, tell, Problem } from "../say";
import { loadTheme, type Theme, type WorkingTheme } from "../theme";
import { lookAt, type VisualFinding, type VisualResult } from "../visual";
import { besideTheme, short, text } from "./render";

export const check: Command = {
  about: "say what is wrong with it",
  help: `flawtrail-theme check <folder or file> [--visual]

Whether the theme works: its files, its values, and every template with a report
that has findings and one that has none. Takes more than one.

  --visual          lay it out with every made-up report as well, and look for text that is
                    cut off or hard to read, fonts and pictures that are missing, empty
                    pages, headings alone at the end of a page, dead links, wrong page
                    numbers, and pictures of the wrong size in the Word file. Writes a
                    picture with all pages of each report: look at them.
  --sample <list>   only these, such as 0,5 (${SAMPLE_SIZES.join(",")})
  --lang <list>     only these languages (${SAMPLE_LANGS.join(",")})
  --report <file>   with a report of your own as well
  --out <folder>    for the pictures (beside the theme)

What nobody can be sure of without looking is listed by itself, and doesn't count as wrong.`,
  options: { visual: { type: "boolean" }, sample: { type: "string" }, lang: { type: "string" }, report: { type: "string" }, out: { type: "string" } },
  async run(args, o) {
    if (!args.length) throw new Problem("Which theme? flawtrail-theme check <folder or file>");
    if (args.length > 1 && o.out) throw new Problem("--out is for one theme.");
    const choices = o.visual ? choicesOf(text(o.sample), text(o.lang)) : [];
    const own = o.visual && o.report ? await readReportFile(String(o.report)) : undefined;
    const results = [];
    let code = 0;
    for (const path of args) {
      const theme = await loadTheme(path);
      const works = !theme.problems.length && !!theme.checked;
      if (!o.json) sayTheme(theme);
      let visual: VisualResult | undefined;
      if (works && o.visual) {
        const make = await maker();
        try {
          visual = await lookAt(make, { theme: theme as WorkingTheme, own }, [...choices, ...(own ? [choiceOf({}, true)] : [])], text(o.out) ?? besideTheme(theme, `${theme.theme?.id ?? "theme"}-pages`), tell);
        } finally {
          await make.close();
        }
        if (!o.json) sayVisual(visual);
      }
      const ok = works && !visual?.findings.some((f) => !f.unsure);
      if (!ok) code = 1;
      results.push({ theme: theme.name, path: theme.path, ok, problems: theme.problems, notes: theme.notes, ...(works && theme.theme && { about: aboutOf(theme) }), ...(visual && { visual }) });
    }
    if (o.json) say(JSON.stringify(results.length === 1 ? results[0] : results));
    return code;
  },
};

/** Every size in every language, and a draft and a retest of the usual one. */
export function choicesOf(samples?: string, langs?: string): Choice[] {
  const list = (said: string | undefined, all: readonly (string | number)[]) => (said ? said.split(",").map((s) => s.trim()).filter(Boolean) : all.map(String));
  const sizes = list(samples, SAMPLE_SIZES);
  const all = list(langs, SAMPLE_LANGS);
  const out = all.flatMap((lang) => sizes.map((sample) => choiceOf({ sample, lang }, false)));
  const usual = out.find((c) => c.sample === 5);
  return usual ? [...out, { ...usual, stage: "draft" }, { ...usual, stage: "retest" }] : out;
}

/** What a person has to look at before others get it. */
function aboutOf(t: Theme) {
  const { tokens, components } = t.checked!;
  const { theme } = t;
  const fonts = tokens.fonts.custom.map((f) => `${f.family}: ${theme!.assets.find((a) => a.id === f.assetId)?.license ?? "no licence"}`);
  const written = Object.fromEntries(components.map((c) => [`components/${c.name}/`, `${c.template}\n${c.css}`]));
  return {
    id: theme!.id, version: theme!.version, publisher: theme!.publisher, license: theme!.license,
    sha256: hashOf(writeTheme(theme!)),
    company: tokens.identity.companyName,
    fonts: [...new Set(fonts)],
    pictures: theme!.assets.filter((a) => !tokens.fonts.custom.some((f) => f.assetId === a.id)).map((a) => a.name),
    components: [...Object.keys(tokens.code?.components ?? {}), ...components.map((c) => c.name)],
    mentions: findMentions({ ...themeCodeFiles(tokens.code), ...written }, []).map((m) => ({ file: m.file, line: m.line, text: m.text })),
  };
}

function sayTheme(t: Theme) {
  if (t.problems.length || !t.checked) {
    say(`${t.name} doesn't work yet.`, ...t.problems.map((p) => `  ${place(p)}  ${p.message}`));
  } else {
    const a = aboutOf(t);
    // Its file is what others get, and no company of theirs should be in it.
    const real = t.isFolder || a.company === DEMO.company ? "" : "  <- not the made-up one. Is it real?";
    say(
      `${t.name} ${a.version} works. ${a.license}, by ${a.publisher}.`,
      `  Company     ${a.company}${real}`,
      `  Fonts       ${a.fonts.join(", ") || "built in"}`,
      `  Pictures    ${a.pictures.join(", ") || "none"}`,
      `  Components  ${a.components.join(", ") || "none of its own"}`,
      `  SHA-256     ${a.sha256} (when shared)`,
      ...(a.mentions.length ? ["  Look at these before you share it:", ...a.mentions.map((m) => `    ${place(m)}  ${m.text}`)] : []),
    );
  }
  if (t.notes.length) say("  These do nothing:", ...t.notes.map((p) => `    ${place(p)}  ${p.message}`));
}

/** Where to look, when no line of a template drew it. */
const PLACES: Partial<Record<FindingKind, string>> = { loading: "What the theme loads", "word-picture": "The Word file" };

function sayVisual({ findings, reports }: VisualResult) {
  const list = (some: VisualFinding[]) =>
    some.flatMap((f) => {
      const more = f.times - 1;
      const where = [f.page ? `page ${f.page} of ${f.report}` : f.report, more && `and ${plural(more, "more time")}`, f.reports.length > 1 && `in ${f.reports.join(", ")}`].filter(Boolean).join(" ");
      return [`  ${f.from ?? PLACES[f.kind] ?? "Drawn by Flawtrail"}  ${f.element ?? ""}`.trimEnd(), `    ${f.message}`, `    ${where}`, `    -> ${f.fix}`];
    });
  const wrong = findings.filter((f) => !f.unsure);
  const unsure = findings.filter((f) => f.unsure);
  const pages = reports.reduce((n, r) => n + r.pages, 0);
  say("", wrong.length ? `${plural(wrong.length, "thing")} to put right on ${pages} pages:` : `Nothing wrong was found on ${pages} pages.`, ...list(wrong));
  if (unsure.length) say("", "Look at these yourself:", ...list(unsure));
  const sheets = reports.flatMap((r) => r.sheets);
  say("", "All pages, to look at:", ...sheets.map((s) => `  ${short(s)}`));
}
