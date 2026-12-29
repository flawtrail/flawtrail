import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SAMPLE_SIZES, SAMPLE_STAGES } from "@flawtrail/core";
import type { Page } from "puppeteer-core";
import { z } from "zod";
import { closeChrome } from "../chrome";
import { choicesOf } from "../commands/check";
import { working } from "../commands/render";
import { maker, type Maker, type Shown } from "../files";
import { placeOf, type Inspection, type OpenPage, type Pages, type PlacedBlock, type Wanted } from "../inspection";
import { choiceOf, SAMPLE_LANGS, type Choice } from "../report";
import { readReportFile } from "../report-file";
import { place, plural, Problem } from "../say";
import { loadTheme, type Theme, type WorkingTheme } from "../theme";
import { lookAt } from "../visual";
import { asText, lessOf, mm, ofInspection, ofPage, ofStart, shorter, withoutTexts, type Hand } from "./answers";
import { previewsOf } from "./previews";
import type { Tool, ToolResult } from "./rpc";

// What an agent can ask about a theme. It reads: the agent changes the theme with its own tools.

type Report = Choice | "own" | "components";
/** What a short name such as "e7" stands for. */
interface Known {
  ref: string;
  name: string;
  /** Of the theme it was found in. The same line can be another one since. */
  version: string;
  report: Report;
}
/** So many short names, and versions of the theme, are kept. */
const NAMES = 5000;
const VERSIONS = 10;
/** A browser that nobody asks for anything goes after this long. */
const IDLE = 5 * 60_000;
/** For a preview to draw what was just saved. */
const PATIENCE = 8000;

type OnPages = Window & { __FLAWTRAIL_PAGES: Pages };
const element = (page: Page, by: Wanted) => page.evaluate((b) => (window as unknown as OnPages).__FLAWTRAIL_PAGES.element(b), by);

const reportShape = {
  sample: z.enum([...SAMPLE_SIZES.map(String), "own"]).optional().describe('The made-up report to draw: with 0, 5, 50 or 200 findings. "own" is the report file this server was started with, if there is one.'),
  stage: z.enum(SAMPLE_STAGES).optional().describe("A draft, the final report, or one after a retest."),
  lang: z.enum(SAMPLE_LANGS).optional(),
};
const SAME_REPORT = "Left out, the report is the one of the element, or that of the last answer. At first it has 5 findings, final, in English.";
const elementName = z.string().max(20).describe('Its short name from an earlier answer, such as "e7". It still works after the theme was changed.');

/** A tool with its arguments checked. What a person can do something about becomes an answer too. */
function tool<S extends z.ZodRawShape>(name: string, title: string, description: string, shape: S, run: (args: z.infer<z.ZodObject<S>>, told: Parameters<Tool["run"]>[1]) => Promise<ToolResult | string>): Tool {
  const schema = z.strictObject(shape);
  const { $schema: _, ...inputSchema } = z.toJSONSchema(schema, { io: "input" });
  return {
    name,
    title,
    description,
    inputSchema,
    async run(args, told) {
      try {
        const read = schema.safeParse(args);
        if (!read.success) throw new Problem(read.error.issues.map((i) => `${i.path.join(".") || "The arguments"}: ${i.message}`).join("\n"));
        const made = await run(read.data as z.infer<z.ZodObject<S>>, told);
        return typeof made === "string" ? { content: [{ type: "text", text: made }] } : made;
      } catch (e) {
        if (!(e instanceof Problem)) process.stderr.write(`${(e as Error)?.stack ?? e}\n`);
        return { content: [{ type: "text", text: e instanceof Problem ? e.message : `That didn't work: ${(e as Error)?.message ?? e}` }], isError: true };
      }
    },
  };
}

export function themeTools(path: string, reportPath: string | undefined): { tools: Tool[]; start: () => Promise<void>; close: () => Promise<void> } {
  const names = new Map<string, Known>();
  const short = new Map<string, string>();
  let count = 0;
  const versions = new Map<string, WorkingTheme>();
  let first: string | undefined;
  let last: Choice = choiceOf({}, false);
  let make: Maker | undefined;
  let folder: string | undefined;
  let pictures = 0;
  let idle: NodeJS.Timeout | undefined;

  /** Hands out short names for elements of this report. */
  const handOf = (version: string, report: Report): Hand => ({ ref, name }) => {
    const key = JSON.stringify([ref, version, report]);
    const there = short.get(key);
    if (there) return there;
    const id = `e${++count}`;
    names.set(id, { ref, name, version, report });
    short.set(key, id);
    if (names.size > NAMES) {
      names.delete(names.keys().next().value!);
      short.delete(short.keys().next().value!);
    }
    return id;
  };

  async function load(): Promise<Theme> {
    const theme = await loadTheme(path);
    if (theme.checked && !theme.problems.length) {
      first ??= theme.version;
      versions.delete(theme.version);
      versions.set(theme.version, theme as WorkingTheme);
      for (const v of versions.keys()) if (versions.size > VERSIONS && v !== first) versions.delete(v);
    }
    return theme;
  }
  const shownWith = async (theme: Theme): Promise<Shown> => ({ theme: working(theme), own: reportPath ? await readReportFile(reportPath) : undefined });
  const reportOf = (args: { sample?: string; stage?: string; lang?: string }, from?: Choice): Choice => {
    const usual = from ?? last;
    return choiceOf({ sample: args.sample ?? String(usual.sample), stage: args.stage ?? usual.stage, lang: args.lang ?? usual.lang }, !!reportPath);
  };

  async function onPages<T>(shown: Shown, choice: Choice, work: (page: Page, pages: number) => Promise<T>): Promise<T> {
    clearTimeout(idle);
    make ??= await maker();
    try {
      return await make.onPages(shown, choice, work, { trace: true });
    } finally {
      idle = setTimeout(() => void closeChrome(), IDLE);
      idle.unref();
    }
  }
  const saidOf = (c: Choice) => (c.sample === "own" ? { sample: "own", stage: c.stage } : { sample: String(c.sample), stage: c.stage, lang: c.lang });

  function known(id: string): Known & { choice: Choice } {
    const it = names.get(id);
    if (!it) throw new Problem(`There is no element ${id}. Its name comes from an answer of this server. inspect_selection gives the one that somebody has selected, and inspect_element finds one by its line, selector or text.`);
    if (it.report === "components") throw new Problem(`${it.name} was selected in the list of components, and not in a report. Find it in one by its line: inspect_element with file and line.`);
    if (it.report === "own") throw new Problem(`${it.name} was selected in a report of somebody's own, which this server can't draw. Start it with --report <file> for that, or find the element by its line in a made-up report: inspect_element with file and line.`);
    return { ...it, choice: it.report };
  }
  /** What to ask the pages for, when it was found in an earlier version of the theme. */
  async function refNow(page: Page, it: Known, version: string): Promise<string> {
    if (it.version === version) return it.ref;
    const before = versions.get(it.version)?.checked.tokens.code ?? null;
    const [ref] = await page.evaluate((refs, code) => (window as unknown as OnPages).__FLAWTRAIL_PAGES.now(refs, code), [it.ref], before as object | null);
    if (!ref) throw new Problem(`${it.name} isn't in this report any more, since the theme was changed.`);
    return ref;
  }

  /** The element that the arguments are about, in the theme as it is now. */
  async function find(page: Page, by: Omit<Wanted, "ref"> & { element?: string }, version: string): Promise<{ of: number; found: Inspection }> {
    const { element: id, ...wanted } = by;
    const { of, found } = await element(page, id ? { ref: await refNow(page, known(id), version), page: by.page } : wanted);
    if (found) return { of, found };
    if (of) throw new Problem(`Only ${plural(of, "element")} of the report ${of === 1 ? "is" : "are"} like that, so there is no number ${by.nth}.`);
    const where = by.file ? `Line ${by.line} of ${by.file} draws nothing` : id ? `${id} isn't` : "Nothing like that is";
    throw new Problem(`${where}${by.file ? "" : " there"}${by.page ? ` on page ${by.page}` : " in this report"}. Another report can have it: see sample, stage and lang.`);
  }

  function pictureFolder(): string {
    return (folder ??= mkdtempSync(join(tmpdir(), "flawtrail-theme-")));
  }

  const inspectSelection = tool(
    "inspect_selection",
    "What somebody has selected",
    'The element that a person has selected in the open preview of this theme, in a browser or in VS Code. Call this first when somebody says "this", "this chart" or "here", or asks about something without saying which file or page it is on. Says what drew it (file, line and column), its size on paper, why it is on this page with the numbers that decided it, the CSS rules that made it so, and the values it got. The preview can be behind for a moment after a save: this waits for it.',
    { preview: z.string().max(12).optional().describe("Which one, when several previews have something selected. An answer without it says which there are.") },
    async ({ preview }) => {
      const until = Date.now() + PATIENCE;
      for (;;) {
        const theme = await load();
        const works = !!theme.checked && !theme.problems.length;
        const previews = await previewsOf(path);
        const pages = previews.flatMap((p) => (p === "other" ? [] : p.pages.map((it) => ({ ...it, id: it.id.slice(0, 6), inEditor: p.inEditor }))));
        const chosen = pages.filter((p) => !preview || p.id === preview);
        const selected = chosen.flatMap((p) => (p.page?.state.selected ? [{ ...p, page: p.page, it: p.page.state.selected }] : []));
        const behind = works && selected.some((s) => s.page.version !== theme.version);
        if (behind && Date.now() < until) {
          await new Promise((done) => setTimeout(done, 250));
          continue;
        }

        if (!pages.length) {
          if (previews.length) throw new Problem(previews.includes("other") ? "The open preview is of another version of the theme kit, so this server doesn't understand it. Update both to the same version." : "A preview of this theme has been started, but its page isn't open anywhere.");
          throw new Problem(`No preview of this theme is open. The person can open one in VS Code (Flawtrail: Open Preview), or with: flawtrail-theme dev ${theme.path}\nThen they press Inspect and point at something. The other tools here need no preview.`);
        }
        if (!chosen.length) throw new Problem(`There is no preview ${preview} any more. Call this without it.`);
        if (!selected.length) {
          const gone = chosen.find((p) => p.page?.state.gone)?.page?.state.gone;
          throw new Problem(gone ? `${gone} was selected, and it isn't in the report any more. Ask them to select something else.` : `${chosen.length === 1 ? "The preview is" : `${chosen.length} previews of this theme are`} open, and nothing is selected. Ask the person to press Inspect there and then what they mean.`);
        }
        const whereIs = (p: { inEditor: boolean }) => (p.inEditor ? "VS Code" : "a browser");
        if (selected.length > 1) {
          return asText({
            several_previews: `${selected.length} previews of this theme have something selected. Ask the person which one they mean, or take the one that fits what they said. Then call this again with its preview.`,
            previews: selected.map((s) => ({ preview: s.id, where: whereIs(s), selected_seconds_ago: s.ago, name: s.it.name, written_at: s.it.source ? placeOf(s.it.source) : undefined, page: s.it.page ?? undefined })),
          });
        }

        const [one] = selected as [(typeof selected)[0]];
        const isOwn = one.page.report.sample === "own";
        const report = reportIn(one.page);
        if (typeof report === "object") last = report;
        const found = isOwn && !reportPath ? withoutTexts(one.it) : one.it;
        const notes = [
          behind && "The preview still shows the theme from before the last change. Call this again in a moment.",
          !works && `The theme doesn't work since the last change, so this is from before it: ${theme.problems.slice(0, 5).map((p) => `${place(p)} ${p.message}`).join("; ")}`,
          isOwn && !reportPath && "The preview shows a report of somebody's own, so what it says is left out. This server gets that only when it is started with --report.",
          report === "components" && "It was selected in the preview's list of components, where nothing is on a page.",
          pages.length > 1 && `${pages.length === 2 ? "Another preview" : `${pages.length - 1} other previews`} of this theme ${pages.length === 2 ? "is" : "are"} open${preview ? "" : ", with nothing selected"}.`,
        ].filter((n) => n !== false);
        return asText(
          { theme: theme.path, preview: one.id, where: whereIs(one), selected_seconds_ago: one.ago, report: typeof report === "object" ? saidOf(report) : report === "own" ? { sample: "own" } : undefined, notes: notes.length ? notes : undefined, selected: ofInspection(found, handOf(one.page.version, report)) },
          lessOf(),
        );
      }
    },
  );
  const reportIn = ({ view, report }: OpenPage): Report => {
    if (view === "components") return "components";
    if (report.sample === "own" && !reportPath) return "own";
    return choiceOf(report, !!reportPath);
  };

  const inspectElement = tool(
    "inspect_element",
    "One element of the report",
    `All about one element, like inspect_selection, of the theme as it is saved now. It needs no open preview. Give one of: element, file and line, selector, or text. ${SAME_REPORT}`,
    {
      element: elementName.optional(),
      file: z.string().max(200).optional().describe('In the theme\'s folder, such as "components/chart.vue". With line.'),
      line: z.int().min(1).optional(),
      selector: z.string().max(400).optional().describe('CSS, as in the report\'s HTML: ".chart h2". Can go together with text.'),
      text: z.string().max(200).optional().describe("Something it says."),
      page: z.int().min(1).optional().describe("Only on this page."),
      nth: z.int().min(1).optional().describe("Which one, when there are several. The answer says how many."),
      ...reportShape,
    },
    async ({ sample, stage, lang, ...by }) => {
      if ([by.element, by.file, by.selector ?? by.text].filter((v) => v !== undefined).length !== 1 || (by.file === undefined) !== (by.line === undefined)) throw new Problem("Say which element, in one way: element, file and line, selector, or text.");
      const choice = reportOf({ sample, stage, lang }, by.element ? known(by.element).choice : undefined);
      const theme = await load();
      const file = by.file?.replaceAll("\\", "/").replace(/^\.\//, "");
      if (file && theme.files[file] === undefined) throw new Problem(`The theme has no file ${file}. Give it as it is called in the theme's folder, such as templates/document.vue.`);
      const shown = await shownWith(theme);
      return onPages(shown, choice, async (page) => {
        const { of, found } = await find(page, { ...by, file }, theme.version).catch((e: Error) => {
          throw e.message.includes("valid selector") ? new Problem(`${by.selector} isn't a CSS selector.`) : e;
        });
        last = choice;
        return asText({ report: saidOf(choice), found: of > 1 ? `${by.nth ?? 1} of ${of}` : undefined, selected: ofInspection(found, handOf(theme.version, choice)) }, lessOf());
      });
    },
  );

  const inspectPage = tool(
    "inspect_page",
    "What is on a page",
    `What stands on one page, from top to bottom, with the height of each block, how much room is left at the end, and what the page layout did to a block (moved, cut, made smaller). ${SAME_REPORT}`,
    { page: z.int().min(1).describe("Counted from 1, with the cover."), ...reportShape },
    async ({ page: n, ...report }) => {
      const choice = reportOf(report);
      const theme = await load();
      return onPages(await shownWith(theme), choice, async (page, pages) => {
        const found = await page.evaluate((i) => (window as unknown as OnPages).__FLAWTRAIL_PAGES.page(i), n);
        if (!found) throw new Problem(`There is no page ${n}. This report has ${plural(pages, "page")}.`);
        last = choice;
        const all = ofPage(found, handOf(theme.version, choice));
        const { some, more } = shorter(all.blocks, 60);
        return asText({ report: saidOf(choice), ...all, blocks: some, blocks_left_out: more + found.more || undefined });
      });
    },
  );

  const explainPagination = tool(
    "explain_pagination",
    "Why pages begin where they do",
    `Why each page of a report begins where it does: what moved, was cut, or has a page break before it, with how much it needed and how much room there was, and how much stayed empty on the page before. These are the decisions of Flawtrail's page layout itself. Where it says that the reason isn't known, don't guess one. For one element, see its pagination in inspect_element. ${SAME_REPORT}`,
    { from: z.int().min(1).optional().describe("The first page to tell about, for a long report."), ...reportShape },
    async ({ from = 1, ...report }) => {
      const choice = reportOf(report);
      const theme = await load();
      return onPages(await shownWith(theme), choice, async (page, pages) => {
        if (from > pages) throw new Problem(`There is no page ${from}. This report has ${plural(pages, "page")}.`);
        const all = await page.evaluate(() => (window as unknown as OnPages).__FLAWTRAIL_PAGES.starts());
        last = choice;
        const { some, more } = shorter(all.slice(from - 1).map((s) => ofStart(s, handOf(theme.version, choice))), 40);
        return asText({ report: saidOf(choice), pages, starts: some, left_out: more ? `${plural(more, "page")}. Call this again with from: ${from + some.length}` : undefined });
      });
    },
  );

  const screenshotPage = tool(
    "screenshot_page",
    "A picture of a page",
    `A picture of one page as Flawtrail prints it, or of one element. Look at it after a change that numbers don't tell about. ${SAME_REPORT}`,
    {
      page: z.int().min(1).optional().describe("Counted from 1, with the cover. For an element that is cut, the page with the part to show."),
      element: elementName.optional().describe("Only this element, with a little around it."),
      save: z.boolean().optional().describe("Also put it in a temporary folder and say where. The folder goes when this server ends."),
      ...reportShape,
    },
    async ({ page: n, element: id, save, ...report }) => {
      if (n === undefined && !id) throw new Problem("Which page, or which element?");
      const choice = reportOf(report, id ? known(id).choice : undefined);
      const theme = await load();
      return onPages(await shownWith(theme), choice, async (page, pages) => {
        const found = id ? (await find(page, { element: id, page: n }, theme.version)).found : null;
        const on = found?.page ?? n!;
        if (n !== undefined && on !== n) throw new Problem(`${found!.name} isn't on page ${n}. It is on ${found!.parts.join(", ")}.`);
        const box = await page.evaluate((i, ref) => (window as unknown as OnPages).__FLAWTRAIL_PAGES.place(i, ref), on, found?.ref ?? null);
        if (!box) throw new Problem(`There is no page ${on}. This report has ${plural(pages, "page")}.`);
        const around = found ? 16 : 0;
        const clip = { x: Math.max(0, box.x - around), y: Math.max(0, box.y - around), width: Math.max(1, box.width) + 2 * around, height: Math.max(1, box.height) + 2 * around };
        // As large as a model looks at a picture.
        const scale = Math.min(2, 1500 / Math.max(clip.width, clip.height));
        const data = Buffer.from(await page.screenshot({ type: "png", captureBeyondViewport: true, clip: { ...clip, scale } }));
        last = choice;
        const file = save ? join(pictureFolder(), `${++pictures}-page-${on}.png`) : undefined;
        if (file) writeFileSync(file, data);
        return { content: [{ type: "text", text: asText({ report: saidOf(choice), page: on, pages, element: found ? { element: id, name: found.name } : undefined, file }) }, { type: "image", data: data.toString("base64"), mimeType: "image/png" }] };
      });
    },
  );

  const validateTheme = tool(
    "validate_theme",
    "Whether the theme works",
    "What is wrong with the theme: its files and values, and what can be seen on the pages it makes, such as text that is cut off or hard to read, missing fonts and pictures, empty pages, headings alone at the end of a page, dead links, and pictures of the wrong size in Word. Call it when a change is done. What is listed under look_yourself isn't sure to be wrong.",
    {
      thorough: z.boolean().optional().describe("With every made-up report: 0, 5, 50 and 200 findings, in both languages, and a draft and a retest. Takes a minute or more. Without it only the usual one with 5 findings."),
      pictures: z.boolean().optional().describe("Also put a picture with all pages of each report in a temporary folder, and say where. The folder goes when this server ends."),
    },
    async ({ thorough, pictures: wanted }, told) => {
      const theme = await load();
      const wrong = theme.problems.map((p) => ({ at: place(p), message: p.message }));
      const notes = theme.notes.map((p) => ({ at: place(p), message: p.message }));
      if (wrong.length || !theme.checked) {
        const { some, more } = shorter(wrong, 40);
        return asText({ works: false, problems: some, more_problems: more || undefined, does_nothing: shorter(notes, 20).some });
      }
      const shown = await shownWith(theme);
      const choices = [...choicesOf(thorough ? undefined : "5", thorough ? undefined : "en").filter((c) => thorough || c.stage === "final"), ...(shown.own ? [choiceOf({}, true)] : [])];
      clearTimeout(idle);
      make ??= await maker();
      let done = 0;
      const { findings, reports } = await lookAt(make, shown, choices, wanted ? pictureFolder() : null, (line) => told(line, ++done, choices.length));
      const list = findings.map((f) => ({ sure: !f.unsure, at: f.from, element: f.element, page: f.page, message: f.message, what_to_do: f.fix, times: f.times > 1 ? f.times : undefined, reports: f.reports }));
      const say = (sure: boolean) => shorter(list.filter((f) => f.sure === sure).map(({ sure: _, ...f }) => f), 30);
      const [bad, unsure] = [say(true), say(false)];
      return asText({
        works: !bad.some.length,
        looked_at: reports.map((r) => ({ report: r.report, pages: r.pages, pictures: r.sheets.length ? r.sheets : undefined })),
        wrong_on_the_pages: bad.some,
        more_wrong: bad.more || undefined,
        look_yourself: unsure.some,
        more_to_look_at: unsure.more || undefined,
        does_nothing: notes.length ? shorter(notes, 20).some : undefined,
      });
    },
  );

  const compareLayout = tool(
    "compare_layout",
    "What a change did to the pages",
    `Compares the pages of a report before and after the theme was changed: how many there are, and which blocks are on another page, are taller or smaller, are new or gone. Before is the last other version of the theme that a tool here looked at, so inspect something, change the theme, and call this. ${SAME_REPORT}`,
    {
      since: z.enum(["last", "start"]).optional().describe('"start" compares with the theme as it was when this server started, instead of the last other version it saw.'),
      element: elementName.optional().describe("Also says all about the size and place of this element, before and after."),
      ...reportShape,
    },
    async ({ since = "last", element: id, ...report }) => {
      const choice = reportOf(report, id ? known(id).choice : undefined);
      const theme = await load();
      const now = await shownWith(theme);
      const before = since === "start" ? versions.get(first!) : [...versions.values()].findLast((v) => v.version !== theme.version);
      if (!before || before.version === theme.version) throw new Problem(`The theme is the same as ${since === "start" ? "when this server started" : "every time this server has looked at it"}, so there is nothing to compare. Change it first.`);

      const it = id ? known(id) : undefined;
      const read = (page: Page, version: string) =>
        (async () => {
          const blocks = await page.evaluate(() => (window as unknown as OnPages).__FLAWTRAIL_PAGES.blocks());
          const ref = it && (await refNow(page, it, version).catch(() => null));
          return { blocks, found: ref ? (await element(page, { ref })).found : null };
        })();
      const old = await onPages({ ...now, theme: before }, choice, async (page, pages) => ({ pages, ...(await read(page, before.version)) }));
      const [is, refs] = await onPages(now, choice, async (page, pages) => {
        const all = [...new Set(old.blocks.map((b) => b.ref).filter(Boolean))];
        const there = await page.evaluate((r, code) => (window as unknown as OnPages).__FLAWTRAIL_PAGES.now(r, code), all, (before.checked.tokens.code ?? null) as object | null);
        return [{ pages, ...(await read(page, theme.version)) }, new Map(all.map((r, i) => [r, there[i] ?? null]))] as const;
      });
      last = choice;

      const [a, b] = [together(old.blocks), together(is.blocks)];
      const hand = handOf(theme.version, choice);
      const kept = new Set<string>();
      const changed: object[] = [], gone: object[] = [];
      let same = 0;
      const says = (x: Placed) => ({ name: x.name, says: x.text || undefined, written_at: x.source ? placeOf(x.source) : undefined });
      const where = (x: Placed) => ({ pages: x.pages, height_mm: mm(x.height) });
      for (const [ref, x] of a) {
        const y = b.get(refs.get(ref) ?? "");
        if (!y) {
          gone.push({ ...says(x), before: where(x) });
          continue;
        }
        kept.add(refs.get(ref)!);
        if (x.pages.join() === y.pages.join() && Math.abs(mm(x.height) - mm(y.height)) < 0.2) same++;
        else changed.push({ element: hand({ ref: refs.get(ref)!, name: y.name }), ...says(y), before: where(x), after: where(y) });
      }
      const added = [...b].filter(([ref]) => !kept.has(ref)).map(([ref, y]) => ({ element: hand({ ref, name: y.name }), ...says(y), after: where(y) }));
      const sizeOf = (i: Inspection | null, version: string) => {
        if (!i) return "not in the report";
        const all = ofInspection(i, handOf(version, choice));
        return { page: all.page, also_on_pages: all.also_on_pages, written_at: all.written_at, pagination: all.pagination, layout: all.layout };
      };
      const [c, n, g] = [shorter(changed, 40), shorter(added, 15), shorter(gone, 15)];
      return asText(
        {
          report: saidOf(choice),
          compared_with: since === "start" ? "the theme when this server started" : "the last other version of the theme that this server looked at",
          pages: { before: old.pages, after: is.pages },
          element: it ? { element: id, name: it.name, before: sizeOf(old.found, before.version), after: sizeOf(is.found, theme.version) } : undefined,
          blocks_that_are_the_same: same,
          changed: c.some,
          more_changed: c.more || undefined,
          new: n.some,
          more_new: n.more || undefined,
          gone: g.some,
          more_gone: g.more || undefined,
        },
        [
          ["all but the first ten blocks that are new or gone", (x) => ({ ...x, new: x.new.slice(0, 5), gone: x.gone.slice(0, 5) })],
          ["all but the first fifteen blocks that changed", (x) => ({ ...x, changed: x.changed.slice(0, 15) })],
        ],
      );
    },
  );

  return {
    tools: [inspectSelection, inspectElement, inspectPage, explainPagination, compareLayout, screenshotPage, validateTheme],
    // What the theme was like before anybody changed it. One that isn't there or doesn't work can still become one.
    start: () => load().then(() => undefined, () => undefined),
    async close() {
      clearTimeout(idle);
      await make?.close();
      if (folder) rmSync(folder, { recursive: true, force: true });
    },
  };
}

interface Placed extends Pick<PlacedBlock, "name" | "text" | "source" | "height"> {
  pages: number[];
}
/** The parts of a block that was cut as one. */
function together(blocks: PlacedBlock[]): Map<string, Placed> {
  const out = new Map<string, Placed>();
  for (const b of blocks) {
    if (!b.ref) continue;
    const there = out.get(b.ref);
    if (there) {
      there.height += b.height;
      if (!there.pages.includes(b.page)) there.pages.push(b.page);
    } else out.set(b.ref, { name: b.name, text: b.text, source: b.source, height: b.height, pages: [b.page] });
  }
  return out;
}
