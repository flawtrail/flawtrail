import { mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { pagePicture } from "@flawtrail/print";
import type { Command, Options } from "../cli";
import { maker, type Shown } from "../files";
import { choiceOf } from "../report";
import { readReportFile } from "../report-file";
import { Problem, place, plural, say, tell } from "../say";
import { loadTheme, type Theme, type WorkingTheme } from "../theme";

/** What says which report a theme is shown with, for every command that shows one. */
export const REPORT_OPTIONS = { sample: { type: "string" }, stage: { type: "string" }, lang: { type: "string" }, report: { type: "string" } } as const;
export const REPORT_HELP = `  --sample <n>      a made-up report with 0, 5, 50 or 200 findings (5)
  --stage <stage>   draft, final or retest (final)
  --lang <language> en or nb (en)
  --report <file>   a report of your own instead. "flawtrail-theme reference report" says how`;

/** The one folder or file a command is about. */
export function onePath(args: string[], command: string): string {
  if (args.length !== 1) throw new Problem(args.length ? `Give one folder, not ${args.length}: ${args.join(", ")}.` : `Which theme? flawtrail-theme ${command} <folder>`);
  return args[0]!;
}
/** The theme, when a report can be shown with it. What is wrong is said either way. */
export function working(theme: Theme): WorkingTheme {
  const wrong = theme.problems.map((p) => `  ${place(p)}  ${p.message}`);
  if (theme.problems.length || !theme.checked) throw new Problem([`${theme.name} doesn't work yet:`, ...wrong].join("\n"), 1);
  return theme as WorkingTheme;
}
export async function shownBy(path: string, options: Options): Promise<Shown> {
  return { theme: working(await loadTheme(path)), own: options.report ? await readReportFile(String(options.report)) : undefined };
}
/** Beside the theme and never in its folder, where it would become part of it. */
export const besideTheme = (theme: Theme, name: string): string => join(dirname(theme.path), name);
export const text = (v: string | boolean | undefined): string | undefined => (typeof v === "string" ? v : undefined);
/** A path as short as it can be written from here. */
export const short = (path: string): string => {
  const from = relative(process.cwd(), path);
  return from && !from.startsWith("..") ? from : path;
};

const FORMATS = ["pdf", "docx", "png"] as const;

export const render: Command = {
  about: "make a PDF, a Word file or pictures of a report with it",
  help: `flawtrail-theme render <folder or file> --format pdf|docx|png

Makes the files Flawtrail makes, with a made-up report.

  --format <format> pdf, docx or png: a picture of each page
${REPORT_HELP}
  --pages <from-to> png: only these pages, such as 1-3
  --out <path>      the file, or the folder for pictures (beside the theme)`,
  options: { ...REPORT_OPTIONS, format: { type: "string" }, pages: { type: "string" }, out: { type: "string" } },
  async run(args, o) {
    const path = onePath(args, "render");
    const given = text(o.out);
    const format = (text(o.format) ?? (given && extname(given).slice(1))) as (typeof FORMATS)[number] | undefined;
    if (!format || !FORMATS.includes(format)) throw new Problem(`Which format? --format ${FORMATS.join("|")}`);
    const choice = choiceOf({ sample: text(o.sample), stage: text(o.stage), lang: text(o.lang) }, !!o.report);
    const shown = await shownBy(path, o);
    const make = await maker();
    const files: { path: string; bytes: number }[] = [];
    let pages: number | undefined;
    const save = async (to: string, data: Buffer) => {
      await mkdir(dirname(to), { recursive: true });
      await writeFile(to, data).catch((e: NodeJS.ErrnoException) => {
        throw new Problem(e.code === "EBUSY" || e.code === "EPERM" ? `${to} is open in another program. Close it there first.` : `${to} couldn't be written: ${e.message}`);
      });
      files.push({ path: to, bytes: data.length });
    };
    try {
      const name = `${shown.theme.theme?.id ?? "theme"}`;
      if (format === "docx") await save(resolve(given ?? besideTheme(shown.theme, `${name}.docx`)), await make.word(shown, choice));
      else if (format === "pdf") {
        const made = await make.pdf(shown, choice);
        pages = made.pages;
        await save(resolve(given ?? besideTheme(shown.theme, `${name}.pdf`)), made.file);
      } else {
        const folder = resolve(given ?? besideTheme(shown.theme, `${name}-pages`));
        await make.onPages(shown, choice, async (page, count) => {
          pages = count;
          const [from, to] = range(text(o.pages), count);
          for (let n = from; n <= to; n++) await save(join(folder, `page-${String(n).padStart(3, "0")}.png`), await pagePicture(page, n));
        });
      }
    } finally {
      await make.close();
    }
    if (o.json) say(JSON.stringify({ files, ...(pages !== undefined && { pages }) }));
    else {
      say(files.length > 3 ? `${short(dirname(files[0]!.path))}: ${files.length} pictures` : files.map((f) => `${short(f.path)}  ${Math.ceil(f.bytes / 1024)} kB`).join("\n"));
      if (pages !== undefined && format !== "png") tell(plural(pages, "page"));
    }
    return 0;
  },
};

function range(said: string | undefined, pages: number): [number, number] {
  if (!said) return [1, pages];
  const m = /^(\d+)(?:-(\d+))?$/.exec(said);
  const from = Number(m?.[1]), to = Math.min(pages, Number(m?.[2] ?? m?.[1]));
  if (!m || from < 1 || to < from) throw new Problem(`--pages ${said}: write it as 1-3. The report has ${plural(pages, "page")}.`);
  return [from, to];
}
