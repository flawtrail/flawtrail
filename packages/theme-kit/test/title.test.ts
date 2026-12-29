import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTexts } from "@flawtrail/i18n/files";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chrome, closeChrome } from "../src/chrome";
import { maker, type Maker, type Shown } from "../src/files";
import { choiceOf } from "../src/report";
import { readReportFile } from "../src/report-file";
import { loadTheme, type WorkingTheme } from "../src/theme";
import { lookAt } from "../src/visual";
import { devPage, emptyFolder, hasChrome } from "./kit";

// A cover gets smaller letters when a word of its title is wider than the line. The page
// layout does that (packages/renderer/src/layout/paginate.ts), and only a browser can show it.

loadTexts();
const dir = emptyFolder();
const LONG = "Personopplysningsbehandlingssystem";
const own = choiceOf({ sample: "own", lang: "nb" }, true);
const SIZE = 48 / 0.75;

let n = 0;
/** A theme with a cover, a page of its own and a back page, for a report with this title. */
async function theme(title: string, css = "", h1 = "<h1>{{ doc.title }}</h1>"): Promise<Shown & { path: string; file: string }> {
  const path = join(dir, `theme-${++n}`);
  mkdirSync(join(path, "templates"), { recursive: true });
  const about = { id: "titles", name: "Titles", version: "1.0.0", description: "Covers with long titles.", publisher: "Kelpie Pay", license: "MIT", values: { fonts: { heading: "Manrope", body: "Source Serif 4" } } };
  writeFileSync(join(path, "theme.json"), JSON.stringify(about));
  writeFileSync(join(path, "templates/document.vue"), `<report-page kind="cover" class="front">${h1}<h2>{{ doc.title }}</h2></report-page>\n<report-page><h1>{{ doc.title }}</h1></report-page>\n<report-page kind="cover"><h1>{{ doc.title }}</h1></report-page>\n`);
  writeFileSync(join(path, "styles.css"), `.front { padding: 20mm; }\nh1, h2 { margin: 0; font: 700 48pt/1.1 var(--d-font-heading); }\n${css}\n`);
  const file = `${path}.json`;
  writeFileSync(file, JSON.stringify({ title, language: "nb" }));
  const made = await loadTheme(path);
  expect(made.problems).toEqual([]);
  return { path, file, theme: made as WorkingTheme, own: await readReportFile(file) };
}

interface Drawn {
  /** In px. */
  size: number;
  style: string | null;
  lines: number;
  /** How much of the width its widest line takes. */
  share: number;
}
/** In the page: how a heading was drawn. */
const measure = (all: Element[]): Drawn[] =>
  all.map((el) => {
    const css = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width);
    const wide = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
    return {
      size: parseFloat(css.fontSize),
      style: el.getAttribute("style"),
      lines: new Set(rects.map((r) => Math.round(r.bottom / 8))).size,
      share: wide / (el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)),
    };
  });

describe.skipIf(!hasChrome)("the title of a cover", () => {
  let make: Maker;
  beforeAll(async () => {
    make = await maker();
  });
  afterAll(async () => {
    await make?.close();
    await closeChrome();
  });
  const drawn = (shown: Shown): Promise<Drawn[]> => make.onPages(shown, own, (page) => page.$$eval(".sk-paged .sk-page :is(h1, h2)", measure));
  const title = async (...args: Parameters<typeof theme>): Promise<Drawn> => (await drawn(await theme(...args)))[0]!;

  it("gets the size at which its longest word just fits, and nothing else gets smaller", async () => {
    const [front, ...others] = await drawn(await theme(`The ${LONG} of Kelpie Pay`));
    expect(front!.size).toBeLessThan(SIZE * 0.75);
    expect(front!.share).toBeGreaterThan(0.98);
    expect(front!.share).toBeLessThanOrEqual(1.001);
    // The line under it, the page after it and the back page.
    expect(others).toHaveLength(3);
    for (const o of others) expect(o).toMatchObject({ size: SIZE, style: null });
  });

  it.each([
    ["words that fit", "The customer platform and everything that belongs to it", "", undefined],
    ["words with a hyphen", "web-app-backend-and-mobile-app-for-customers", "", undefined],
    ["soft hyphens", "Person\u00adopp\u00adlysnings\u00adbehandlings\u00adsystem", "", undefined],
    ["a theme that cuts words on purpose", LONG, "h1 { word-break: break-all; }", undefined],
    ["a title that has to be on one line", LONG, "h1 { white-space: nowrap; }", undefined],
    ["letters whose size is set inside it", LONG, "h1 span { font-size: 48pt; }", "<h1><span>{{ doc.title }}</span></h1>"],
  ])("stays as it is with %s", async (_, text, css, h1) => {
    expect(await title(text, css, h1)).toMatchObject({ size: SIZE, style: null });
  });

  it("isn't made smaller again when the theme has done it", async () => {
    const small = "font-size: 20pt";
    expect(await title(LONG, "", `<h1 style="${small}">{{ doc.title }}</h1>`)).toMatchObject({ style: "font-size: 20pt;", lines: 1 });
    const h1 = `<h1 :style="{ fontSize: fitSize(doc.title, 400, 48, 12) + 'pt' }">{{ doc.title }}</h1>`;
    const { size, lines } = await title(LONG, "", h1);
    expect(lines).toBe(1);
    expect(await title(LONG, ".front { padding: 5mm; }", h1)).toMatchObject({ size, lines: 1 });
  });

  it.each([
    ["overflow-wrap: anywhere", "h1 { overflow-wrap: anywhere; }"],
    ["word-break: break-word", "h1 { word-break: break-word; }"],
    ["a narrow box", "h1 { max-width: 110mm; padding: 0 5mm; border-left: 2mm solid; }"],
    ["a row", ".front { display: flex; } h1 { flex: 1; min-width: 0; } h2 { width: 40mm; }"],
    ["a place of its own", "h1 { position: absolute; left: 30mm; right: 30mm; bottom: 20mm; text-align: right; }"],
    ["lines of the same length", "h1 { text-wrap: balance; letter-spacing: -0.04em; text-transform: uppercase; }"],
  ])("fits with %s", async (_, css) => {
    const { size, share, lines } = await title(LONG, css);
    expect(size).toBeLessThan(SIZE);
    expect(share).toBeGreaterThan(0.97);
    expect(share).toBeLessThanOrEqual(1.001);
    expect(lines).toBe(1);
  });

  it("fits when a word is written in two ways", async () => {
    const { size, share, lines } = await title("Two ways", "", "<h1>Personopplysnings<em>behandlingssystem</em></h1>");
    expect(size).toBeLessThan(SIZE);
    expect(share).toBeLessThanOrEqual(1.001);
    expect(lines).toBe(1);
  });

  it.each([
    ["only the theme's styles name", LONG, 'h1 { font-family: "Fraunces Variable"; font-weight: 900; }'],
    ["has a file of its own for these letters", "Przeźroczystośćłączeniowośćżółtości", ""],
  ])("is measured in the font it is drawn in, also when that %s", async (_, text, css) => {
    const { share, lines } = await title(text, css);
    expect(lines).toBe(1);
    expect(share).toBeGreaterThan(0.98);
    expect(share).toBeLessThanOrEqual(1.001);
  });

  it("gets no smaller than 12 pt, and the check says when a word is cut then", async () => {
    const shown = await theme("x".repeat(150));
    expect((await drawn(shown))[0]).toMatchObject({ size: 16, lines: 3 });
    const { findings } = await lookAt(make, shown, [own], join(dir, "cut"));
    expect(findings.filter((f) => f.page === 1 && f.kind === "word-broken")).not.toEqual([]);
    // A theme with a smaller title than that keeps it.
    expect(await title("x".repeat(150), "h1 { font-size: 10pt; }")).toMatchObject({ style: null });
  });

  it("has the same size in the preview, on the screen of a phone and in the PDF", async () => {
    const { path, file, ...shown } = await theme(LONG);
    const [{ size }] = (await drawn(shown)) as [Drawn];
    const { url, running } = await devPage([path, "--report", file]);
    try {
      for (const width of [1400, 390]) {
        const page = await (await chrome()).newPage();
        await page.setViewport({ width, height: 900 });
        await page.goto(url);
        const heading = await page.waitForSelector(".sk-paged .sk-page h1");
        expect(await heading!.evaluate((el) => (el as HTMLElement).style.fontSize), String(width)).toBe(`${size}px`);
        await page.close();
      }
    } finally {
      running.kill();
    }
  });
});
