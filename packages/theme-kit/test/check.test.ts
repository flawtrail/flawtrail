import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTexts } from "@flawtrail/i18n/files";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeChrome } from "../src/chrome";
import { maker, type Maker } from "../src/files";
import { choiceOf } from "../src/report";
import { readReportFile, type OwnReport } from "../src/report-file";
import { shippedThemes } from "../src/shipped";
import { loadTheme, type WorkingTheme } from "../src/theme";
import { lookAt, type VisualResult } from "../src/visual";
import { wordFindings, type WordPicture } from "../src/word-pictures";
import { emptyFolder, hasChrome, inPackage, inRoot } from "./kit";

loadTexts();
const dir = emptyFolder();

describe.skipIf(!hasChrome)("looking at the pages", () => {
  let make: Maker;
  beforeAll(async () => {
    make = await maker();
  });
  afterAll(async () => {
    await make?.close();
    await closeChrome();
  });
  const look = async (path: string, reports: { sample: string; lang: string }[], out: string, own?: OwnReport): Promise<VisualResult> =>
    lookAt(make, { theme: (await loadTheme(path)) as WorkingTheme, own }, reports.map((r) => choiceOf(r, !!own)), join(dir, out));

  it("finds everything that is wrong with a theme that is wrong in every way, and says where", async () => {
    const { findings, reports } = await look(inPackage("test/rough"), [{ sample: "50", lang: "en" }], "rough");
    const lines = readFileSync(inPackage("test/rough/templates/document.vue"), "utf8").split(/\r?\n/);
    /** The line of the template it points at, or the element. */
    const said = findings.map((f) => `${f.unsure ? "unsure " : ""}${f.kind}: ${f.from?.startsWith("templates/document.vue:") ? lines[Number(f.from.split(":")[1]) - 1]!.trim().slice(0, 40) : (f.from ?? f.element ?? f.message.split(" ")[0])}`);
    expect(said.sort()).toEqual(
      [
        'contrast: <h1 class="pale">{{ doc.title }}</h1>',
        'cut-off: <div class="low"><p>This box is too low ',
        'font: <p class="brandon">Written in a font tha',
        "heading-alone: templates/finding.vue:2",
        'link-dead: <li><a href="#no-such-place">A chapter t',
        "loading: gone",
        'over-margin: <div class="bottom">This stands where th',
        'over-margin: <h2 class="narrow">Internetworking</h2>',
        "page-empty: <report-page>",
        "page-number: <li v-for=\"(entry, i) in toc.slice(0, 4)",
        'past-page: <p class="wide">{{ doc.reference }} {{ d',
        'picture-missing: <img src="/api/assets/gone" alt="A pictu',
        'picture-shape: <img :src="cover.logo" alt="" width="25"',
        'picture-shape: <img :src="cover.logo" alt="Kelpie Pay" ',
        'unsure contrast: <p class="over">A line that starts on th',
        'unsure font: <p class="arrow">From here → to there</p',
        'word-broken: <h2 class="narrow">Internetworking</h2>',
        "word-picture: Kelpie logo",
      ].sort(),
    );
    expect(findings.find((f) => f.kind === "word-picture")).toMatchObject({ message: "In the text: Kelpie logo is 106 by 26 mm, and 30 by 30 mm in the PDF.", fix: expect.stringContaining('<img width="113" height="28">') });
    expect(findings.every((f) => f.fix)).toBe(true);
    expect(reports[0]!.sheets.map((s) => readFileSync(s).subarray(1, 4).toString())).toEqual(["PNG"]);
  }, 120_000);

  it("finds nothing in a theme that draws components its own way and has another cover in Word", async () => {
    const { findings } = await look(inPackage("test/mossgate"), [{ sample: "0", lang: "nb" }, { sample: "5", lang: "en" }], "mossgate");
    expect(findings).toEqual([]);
  }, 120_000);

  // The Norwegian title is one long word, and with 50 findings a cover that draws them is full.
  it.each(shippedThemes())("finds nothing wrong with %s", async (id) => {
    const { findings } = await look(inRoot(`themes/${id}`), [{ sample: "0", lang: "en" }, { sample: "5", lang: "nb" }, { sample: "50", lang: "en" }], id);
    expect(findings.filter((f) => !f.unsure).map((f) => `${f.kind} ${f.from ?? f.element}: ${f.message}`)).toEqual([]);
  }, 240_000);

  it.each(shippedThemes())("has room on the cover of %s for a much longer word", async (id) => {
    const file = join(dir, `${id}-long.json`);
    writeFileSync(file, JSON.stringify({ title: "Personopplysningsbehandlingssystem", language: "nb" }));
    const { findings } = await look(inRoot(`themes/${id}`), [{ sample: "own", lang: "nb" }], `${id}-long`, await readReportFile(file));
    expect(findings.filter((f) => f.page === 1 && !f.unsure).map((f) => f.message)).toEqual([]);
  }, 120_000);
});

describe("pictures in a Word file", () => {
  const A4 = { page: { width: 210, height: 297 }, text: { width: 162, height: 243 } };
  const logo = { part: "word/document.xml", alt: "", width: 40, height: 10, file: { width: 400, height: 100 }, placed: false, hash: "logo" };
  const said = (p: Partial<WordPicture>) => wordFindings({ ...A4, pictures: [{ ...logo, ...p }] }, (hash) => (hash === "logo" ? { name: "Kelpie logo", inPdf: { width: 38, height: 9.5 } } : undefined)).map((f) => f.message);

  it("are fine when they are as large as in the PDF, or only in the Word file", () => {
    expect(said({})).toEqual([]);
    expect(said({ hash: "a screenshot", width: 160, height: 40 })).toEqual([]);
  });
  it.each<[string, Partial<WordPicture>, RegExp]>([
    ["the wrong way round", { width: 10, height: 40 }, /^In the text: Kelpie logo is out of proportion\. It stands 10 by 40 mm, and its file is 400 by 100: width and height are the wrong way round\.$/],
    ["stretched", { height: 20 }, /out of proportion\. .*400 by 100\.$/],
    ["wider than the text", { width: 180, height: 45 }, /larger than the page has room for \(180 by 45 mm\)/],
    ["higher than a header can be", { part: "word/header1.xml", file: { width: 100, height: 100 }, width: 60, height: 60 }, /^In the header: Kelpie logo is 60 mm high, on every page/],
    ["much larger than in the PDF", { width: 100, height: 25 }, /100 by 25 mm, and 38 by 10 mm in the PDF/],
  ])("are said when they are %s", (_, picture, message) => {
    expect(said(picture)).toEqual([expect.stringMatching(message)]);
  });
});

it("knows every theme that comes with Flawtrail", () => {
  expect(shippedThemes()).toEqual(readdirSync(inRoot("themes"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort());
});
