import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contactSheet, mayLoad } from "@flawtrail/print";
import type { Page } from "puppeteer-core";
import type { Finding, FontUse, Inspection, Inspector } from "./finding";
import type { Maker, Shown } from "./files";
import type { Choice } from "./report";
import { plural } from "./say";
import { hashOfPicture, readWord, wordFindings } from "./word-pictures";

/** Something wrong in one or more of the reports the theme was laid out with. */
export interface VisualFinding extends Finding {
  /** Where it was found first. */
  report: string;
  /** How often in all, and in which reports. */
  times: number;
  reports: string[];
}
export interface VisualResult {
  findings: VisualFinding[];
  reports: { report: string; pages: number; sheets: string[] }[];
}

/** "50-nb", "5-en-draft": also the name of its picture. */
export const nameOf = (c: Choice): string => `${c.sample === "own" ? "own" : `${c.sample}-${c.lang}`}${c.stage === "final" ? "" : `-${c.stage}`}`;
/** On the pages between a cover and the last one, no more than this many are measured for contrast in one report. */
const MOST_CONTRAST = 40;

type Kit = Window & { __FLAWTRAIL_INSPECTOR: Inspector };

/** Lays the theme out with each of these reports, says what is wrong on the pages, and puts pictures of all of them in `folder` when there is one. */
export async function lookAt(make: Maker, shown: Shown, choices: Choice[], folder: string | null, told: (line: string) => void = () => {}): Promise<VisualResult> {
  if (folder) await mkdir(folder, { recursive: true });
  // Only its own: what somebody put beside them stays.
  for (const old of folder ? await readdir(folder) : []) if (/^(?:\d+-[a-z]{2}|own)(?:-(?:draft|retest))?(?:-\d+)?\.png$/.test(old)) await rm(join(folder!, old));

  const all = new Map<string, VisualFinding>();
  const add = (report: string, found: Finding[]) => {
    for (const f of found) {
      // The same line of a template does the same wrong thing on many pages. What no line did is known by what it says.
      const key = [f.kind, f.from ?? f.element, f.unsure, ["font", "loading", "word-picture"].includes(f.kind) ? f.message : ""].join("\n");
      const known = all.get(key);
      if (!known) all.set(key, { ...f, report, times: 1, reports: [report] });
      else {
        known.times++;
        if (!known.reports.includes(report)) known.reports.push(report);
      }
    }
  };

  const reports: VisualResult["reports"] = [];
  let seen: string[] = [];
  for (const choice of choices) {
    const report = nameOf(choice);
    const loading: Finding[] = [];
    const { pages, sheets } = await make.onPages(
      shown,
      choice,
      async (page, pages) => {
        const { found, now } = await inspectPages(page, seen);
        seen = now;
        add(report, [...loading, ...found]);
        const sheets: string[] = [];
        for (let from = 1; folder && from <= pages; ) {
          const sheet = await contactSheet(page, { from });
          const file = join(folder, `${report}${pages > sheet.to || from > 1 ? `-${sheets.length + 1}` : ""}.png`);
          await writeFile(file, sheet.data);
          sheets.push(file);
          from = sheet.to + 1;
        }
        return { pages, sheets };
      },
      { trace: true, before: (page) => watchLoading(page, loading) },
    );
    reports.push({ report, pages, sheets });
    told(`${reports.length} of ${choices.length}: ${report}, ${plural(pages, "page")}`);
  }

  // The pictures of a theme are the same in every report, so one Word file for each language says it all.
  for (const choice of choices.filter((c, i) => c.stage === "final" && c.sample !== 0 && choices.findIndex((o) => o.lang === c.lang && o.stage === "final" && o.sample !== 0) === i)) add(nameOf(choice), await inspectWord(make, shown, choice));

  // Surest first, and then as somebody reads the theme.
  const findings = [...all.values()].sort((a, b) => Number(a.unsure ?? false) - Number(b.unsure ?? false) || (a.from ?? "~").localeCompare(b.from ?? "~", "en", { numeric: true }));
  return { findings, reports };
}

/** Says what a page asked for and didn't get. */
function watchLoading(page: Page, found: Finding[]) {
  const say = (url: string, why: string) => {
    const name = url.startsWith("data:") ? "a picture in the CSS" : url;
    if (!found.some((f) => f.message.includes(name))) found.push({ kind: "loading", message: `${name} ${why}`, fix: "Put it in assets/, list it in theme.json, and use it through a value. A theme loads nothing from anywhere else." });
  };
  page.on("requestfailed", (r) => {
    if (!mayLoad(r.url(), new URL(page.url()).origin)) say(r.url(), "isn't loaded: it is somewhere else.");
  });
  page.on("response", (r) => {
    const { pathname } = new URL(r.url());
    if (r.status() >= 400 && pathname.startsWith("/api/assets/")) say(pathname.split("/").at(-1)!, "isn't a picture or font this theme has.");
  });
}

async function inspectPages(page: Page, before: string[]): Promise<{ found: Finding[]; now: string[] }> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const { findings, fonts, contrastPages, seen }: Inspection = await page.evaluate((s) => (window as unknown as Kit).__FLAWTRAIL_INSPECTOR.inspect(s), before);
  return { found: [...findings, ...(await fontFindings(page, fonts)), ...(await contrastFindings(page, contrastPages))], now: seen };
}

// ── Contrast ──

/** The ink away, and everything else as it is: `color` also paints borders and icons. */
const NO_INK = `.sk-paged *, .sk-paged *::before, .sk-paged *::after { -webkit-text-fill-color: transparent !important; text-decoration-line: none !important; text-shadow: none !important; }
.sk-paged svg :is(text, tspan, textPath) { fill: transparent !important; stroke: transparent !important; }`;

async function contrastFindings(page: Page, numbers: number[]): Promise<Finding[]> {
  const found: Finding[] = [];
  const style = await page.addStyleTag({ content: NO_INK });
  try {
    for (const n of numbers.slice(0, MOST_CONTRAST)) {
      const clip = await page.evaluate((i) => {
        const r = document.querySelectorAll(".sk-print .sk-paged > .sk-page")[i]!.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
      }, n - 1);
      const picture = await page.screenshot({ type: "png", encoding: "base64", captureBeyondViewport: true, clip });
      found.push(...(await page.evaluate((i, p) => (window as unknown as Kit).__FLAWTRAIL_INSPECTOR.contrast(i, p), n, `data:image/png;base64,${picture}`)));
    }
  } finally {
    await style.evaluate((s) => (s as Element).remove());
  }
  return found;
}

// ── Fonts ──

/** Families every browser has something for. What that is differs from computer to computer. */
const GENERIC = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|math|emoji)$/;

async function fontFindings(page: Page, uses: FontUse[]): Promise<Finding[]> {
  const cdp = await page.createCDPSession();
  /** The fonts Chrome really drew each of these texts with. */
  const drawn = async (texts: { style: string; text: string }[]) => {
    await page.evaluate((t) => (window as unknown as Kit).__FLAWTRAIL_INSPECTOR.probe(t), texts);
    // Some of the letters are in a part of the font that nothing else on the pages needed.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => void document.fonts.ready.then(() => done(undefined)))));
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "#flawtrail-probe > *" });
    const out: { familyName: string; isCustomFont: boolean; glyphCount: number }[][] = [];
    for (const nodeId of nodeIds) out.push((await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts);
    return out;
  };
  const found: Finding[] = [];
  const said = new Set<string>();
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const fonts = await drawn(uses.map((u) => ({ style: u.style, text: u.characters })));
    for (const [i, use] of uses.entries()) {
      const others = fonts[i]!.filter((f) => !f.isCustomFont);
      if (!others.length) continue;
      const place = { kind: "font" as const, page: use.page, element: use.element, from: use.from };
      const stand = others.toSorted((a, b) => b.glyphCount - a.glyphCount)[0]!.familyName;
      if (others.length === fonts[i]!.length) {
        if (said.has(use.family)) continue;
        said.add(use.family);
        found.push({ ...place, message: GENERIC.test(use.family) ? `The font is only "${use.family}", which is another one on every computer (here ${stand}).` : `The font ${use.family} isn't in the theme. ${stand} stands in for it here, and something else on another computer.`, fix: "Use one of the built-in fonts, or put the file in assets/ and in fonts.custom in theme.json." });
        continue;
      }
      const letters = [...use.characters];
      const missing = (await drawn(letters.map((text) => ({ style: use.style, text })))).flatMap((f, n) => (f.some((x) => !x.isCustomFont) ? [letters[n]!] : [])).filter((c) => !said.has(`${use.family} ${c}`));
      if (!missing.length) continue;
      for (const c of missing) said.add(`${use.family} ${c}`);
      found.push({ ...place, unsure: true, message: `${use.family} has no ${missing.map((c) => `“${c}”`).join(" ")}. ${stand} stands in for it here, and something else on another computer.`, fix: "Write it another way, or draw it as an <svg>." });
    }
    await drawn([]);
  } finally {
    await cdp.detach().catch(() => undefined);
  }
  return found;
}

// ── Word ──

async function inspectWord(make: Maker, shown: Shown, choice: Choice): Promise<Finding[]> {
  const made = new Map<string, string>();
  const file = await make.word(shown, choice, (src, data) => void made.set(hashOfPicture(data), src));
  const inPdf = await make.onPages(shown, choice, (p) =>
    p.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLImageElement>(".sk-print .sk-paged img"), (el) => {
        const r = el.getBoundingClientRect();
        return { id: new URL(el.src, location.href).pathname, width: (r.width * 25.4) / 96, height: (r.height * 25.4) / 96 };
      }),
    ),
  );
  return wordFindings(readWord(file), (hash) => {
    const src = made.get(hash)?.split("?")[0];
    const asset = src && [...shown.theme.assets].find(([id]) => src.endsWith(`/${id}`));
    // The theme's own: a screenshot is as wide as there is room.
    return asset ? { name: asset[1].name, inPdf: inPdf.filter((i) => i.id === src).sort((a, b) => b.width - a.width)[0] } : undefined;
  });
}
