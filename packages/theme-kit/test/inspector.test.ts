import type { ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chrome, closeChrome } from "../src/chrome";
import { BOX, fernlight } from "./fernlight";
import { devPage, emptyFolder, hasChrome } from "./kit";

const folder = join(emptyFolder(), "fernlight");
let running: ChildProcess;
let url = "";
let page: Page;
const write = (file: string, text: string) => writeFileSync(join(folder, file), text);
const later = { timeout: 15_000, interval: 100 };

beforeAll(async () => {
  if (!hasChrome) return;
  fernlight(folder);
  ({ url, running } = await devPage([folder]));
  page = await (await chrome()).newPage();
  await page.setViewport({ width: 1500, height: 900 });
  await page.goto(url);
  await page.waitForSelector(".sk-paged > .sk-page:nth-child(5)");
  await press("Inspect");
}, 60_000);
afterAll(async () => {
  running?.kill();
  await closeChrome();
});

const button = (name: string) => page.waitForSelector(`aria/${name}[role="button"]`);
const press = async (name: string) => (await button(name))!.click({ delay: 100 });
const pane = (): Promise<string> => page.$eval("#kit-inspector", (el) => (el as HTMLElement).innerText.replace(/\s+/g, " "));
/** Presses an element of the pages like a person, in its top left corner. */
async function select(selector: string, nth = 0): Promise<string> {
  const at = await page.evaluate((selector, nth) => {
    const el = document.querySelectorAll(`.sk-paged ${selector}`)[nth]!;
    const all = document.querySelector("[data-pages]")!;
    all.scrollTop += el.getBoundingClientRect().top - all.getBoundingClientRect().top - 60;
    const r = el.getBoundingClientRect();
    return { x: r.left + 1, y: r.top + 1 };
  }, selector, nth);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y, { delay: 100 });
  return pane();
}
const says = (text: string | RegExp) => vi.waitFor(async () => expect(await pane()).toMatch(text), later);
const selected = () => page.$eval('#kit-inspector [aria-current="true"]', (el) => (el as HTMLElement).innerText);
/** From the box model and the list below it, in mm. */
const size = async () => /Size (\S+ × \S+) mm /.exec(await pane())![1]!;

describe.skipIf(!hasChrome)("the inspector", () => {
  it("shows what something is, where it is written and how large it is, at every zoom", async () => {
    const said = await select(".chart");
    expect(said).toContain("components/risk-box.vue:2:3");
    expect(said).toMatch(/Display flex Gap 10%/);
    const at = await size();
    expect(at).toMatch(/ × 63\.4$/);
    for (let i = 0; i < 6; i++) {
      await press("Smaller");
      expect(await size()).toBe(at);
      // Also when it is selected at that size.
      await select(".chart");
      expect(await size()).toBe(at);
    }
    await page.click('button[aria-label$="Fit to the window"]');
  }, 60_000);

  it("says why a block that is never cut moved, and which headings went with it", async () => {
    await select(".box");
    await says(/Moved from page 1 to 2/);
    const [, needs, room] = /needed ([\d.]+) mm and ([\d.]+) mm remained/.exec(await pane())!.map(Number) as [number, number, number];
    expect(needs).toBeCloseTo(160, 0);
    const real = await page.evaluate(() => {
      const [one] = document.querySelectorAll<HTMLElement>(".sk-paged > .sk-page");
      const scale = 25.4 / 96 / one!.currentCSSZoom;
      return { area: one!.querySelector(".sk-page-body")!.getBoundingClientRect().height * scale };
    });
    expect(room).toBeLessThan(real.area - 100);
    expect(needs).toBeGreaterThan(room);
    // The box is in the component, and that is what moved.
    expect(await pane()).toMatch(/It is in the risk-box component, which moved as a whole/);
    await press("Select risk-box");
    expect(await selected()).toContain("risk-box");
    expect(await pane()).toMatch(/It needed 160 mm and [\d.]+ mm remained\. This component is never cut\. The heading “Priority findings” went with it, because a heading stays with what follows it/);
    expect(await select(".kept")).toMatch(/Moved from page 1 to 2 A heading stays with what follows it\. The risk-box component needed/);
  });

  it("knows a page break of the theme, and the rule for main headings", async () => {
    expect(await select(".after")).toMatch(/Starts page 3 There is a page break before it in the theme\. templates\/document\.vue:5:3/);
    expect(await select(".chapter")).toMatch(/This theme starts a new page with each main heading/);
    expect(await select(".next")).toMatch(/Starts page 7 \.too-tall fills page 6\. Select \.too-tall/);
    expect(await select(".words")).toMatch(/Fits on page \d+ .*Why page \d+ starts there/);
  });

  it("goes from part to part of a table that was cut", async () => {
    await select(".sk-table-wrap");
    // The smallest one there is a cell of the head, which is shown on both pages.
    expect(await pane()).toMatch(/Shown again on page 4/);
    while (!(await selected()).includes(".sk-table-wrap")) {
      await page.focus("[data-pages]");
      await page.keyboard.press("ArrowUp");
    }
    expect(await pane()).toMatch(/Part 1 of 3, pages 3 to 5/);
    expect(await pane()).toMatch(/Cut between page 3 and 4 It needed [\d.]+ mm and [\d.]+ mm remained, so it was cut between two rows\. The row “Row \d+” needed [\d.]+ mm and [\d.]+ mm remained/);
    await press("Next part");
    await says(/Part 2 of 3/);
    const first = await page.$$eval(".sk-paged > .sk-page:nth-child(4) .line", (rows) => rows[0]!.textContent);
    await press(await page.$eval("#kit-inspector", (el) => Array.from(el.querySelectorAll("button"), (b) => b.innerText).find((t) => t.startsWith("Select "))!));
    expect(await pane()).toContain(`Moved from page 3 to 4`);
    expect(await page.$eval(".kit-outline[data-kind=selected]", (el) => el.textContent)).toContain(".line");
    expect(first).toMatch(/^Row \d+$/);
  });

  it("says that something was made smaller", async () => {
    expect(await select(".too-tall")).toMatch(/Made smaller, to [\d.]+% It needs 400 mm and a whole page has [\d.]+ mm\. It is never cut, so all of it is drawn at/);
  });

  it("counts what the same line draws, and goes through it", async () => {
    expect(await select(".bar", 0)).toMatch(/\.bar 1 of 6/);
    await press("Next one");
    await says(/\.bar 2 of 6/);
    for (let i = 0; i < 2; i++) await press("Previous one");
    await says(/\.bar 6 of 6/);
  });

  it("has the values, the loops and the rules, with their lines", async () => {
    const tab = (name: string) => page.locator(`#kit-inspector ::-p-aria([name="${name}"][role="tab"])`).click({ delay: 100 });
    await select(".bar", 1);
    await tab("Data");
    await says(/Given to Risk box lines: 3 .*Loops around it 2 of 3 n: 2 Read on this tag n: 2/);
    await select(".chart");
    await tab("Styles");
    await says(/\.box \.chart color: var\(--d-primary\); components\/risk-box\.vue:7:1/);
    expect(await page.$$eval("#kit-inspector s", (list) => list.map((s) => s.textContent))).toContain("color: red;");
    expect(await pane()).toMatch(/\.chart display: flex; gap: 10%; height: 63\.4mm; padding: 2mm; color: red; overridden/);
    expect(await pane()).toMatch(/Inherited from \.box \.box color: rgb\(51, 51, 51\); overridden/);
    await tab("Layout");
  });

  it("works with the keyboard alone, and Esc first takes the selection away", async () => {
    await page.focus("[data-pages]");
    await page.keyboard.press("Escape");
    await says(/Press something on a page/);
    await page.keyboard.press("ArrowDown");
    expect(await selected()).toBe("report-flow");
    await page.keyboard.press("ArrowDown");
    const first = await selected();
    await page.keyboard.press("ArrowRight");
    expect(await selected()).not.toBe(first);
    await page.keyboard.press("ArrowUp");
    expect(await selected()).toBe("report-flow");
    expect(await page.$eval("p[role=status].sr-only", (el) => el.textContent)).toMatch(/^report-flow, [\d.]+ by [\d.]+ millimetres, page \d+, templates\/document\.vue line 1$/);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    expect(await page.$("#kit-inspector")).toBeNull();
    expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe("Inspect");
  });

  it("keeps what is selected in sight in a window of another size, and in another report", async () => {
    const inSight = () => page.evaluate(() => {
      const [all, it] = [document.querySelector("[data-pages]")!, document.querySelector(".kit-outline[data-kind=selected]")!].map((el) => el.getBoundingClientRect()) as [DOMRect, DOMRect];
      return it.bottom > all.top && it.top < all.bottom && it.right > all.left && it.left < all.right;
    });
    await press("Inspect");
    await select(".words");
    const settled = () => page.evaluate(() => new Promise((done) => setTimeout(done, 400)));
    const at = /Page (\d+) of/.exec(await pane())![1];
    for (const width of [420, 1000, 2200, 1500]) {
      await page.setViewport({ width, height: 900 });
      await settled();
      expect([width, await inSight(), await page.$eval('[aria-label="Go to page"]', (el) => (el as HTMLInputElement).value)]).toEqual([width, true, at]);
    }
    await page.locator("::-p-text(Norwegian)").click({ delay: 100 });
    await page.waitForSelector('.sk-doc[lang="nb"]');
    await settled();
    expect([await selected(), await inSight()]).toEqual([".words", true]);
    await page.locator("::-p-text(English)").click({ delay: 100 });
    await page.waitForSelector('.sk-doc[lang="en"]');
    await press("Inspect");
  }, 60_000);

  it("changes nothing on the pages, and leaves links and text alone when it is off", async () => {
    const pages = () => page.$eval(".sk-paged", (el) => el.innerHTML);
    const before = await pages();
    await press("Inspect");
    for (const s of [".chart", ".too-tall", ".line", ".words"]) await select(s);
    expect(await pages()).toBe(before);
    const words = () => page.evaluate(() => String(getSelection()));
    const twice = async () => {
      const at = await page.$eval(".sk-paged .after", (el) => {
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + 10, y: r.top + r.height / 2 };
      });
      await page.mouse.click(at.x, at.y, { count: 2, delay: 50 });
    };
    await twice();
    expect(await words()).toBe("");
    await press("Inspect");
    // The pages have more room now, and grow.
    await page.evaluate(() => new Promise((done) => setTimeout(done, 500)));
    await twice();
    expect((await words()).trim()).toBe("After");
    expect(await page.$(".kit-outline")).toBeNull();
    await press("Inspect");
  });
});

describe.skipIf(!hasChrome)("after a save", () => {
  it("has the same element, on its new line and with its new size, and the page stays where it is", async () => {
    await select(".chart");
    const place = () => page.$eval("[data-pages]", (el) => Math.round(el.scrollTop));
    const before = await place();
    write("components/risk-box.vue", BOX.replace('  <div class="chart">', '  <p v-if="props.lines > 9">Many</p>\n  <i></i>\n  <div class="chart wide">').replace("height: 63.4mm", "height: 40mm"));
    await says(/components\/risk-box\.vue:4:3/);
    expect(await size()).toMatch(/ × 40$/);
    expect(await selected()).toBe(".chart");
    expect(await place()).toBe(before);
  });

  it("follows something to another page", async () => {
    write("components/risk-box.vue", BOX.replace("height: 160mm", "height: 90mm"));
    await says(/Page 1 of/);
    expect(await selected()).toBe(".chart");
    await vi.waitFor(async () => expect(await page.$eval(".kit-outline[data-kind=selected]", (el) => el.getBoundingClientRect().top)).toBeGreaterThan(80), later);
  });

  it("keeps the selection while the theme is broken, and says when it is gone", async () => {
    write("components/risk-box.vue", BOX.replace("</b>", "</i>"));
    await page.waitForFunction(() => document.body.innerText.includes("The pages are from before it"));
    expect(await selected()).toBe(".chart");
    write("components/risk-box.vue", '<div class="box">Nothing</div>\n');
    await says(/\.chart isn't in the report any more/);
    expect(await page.$(".kit-outline")).toBeNull();
    write("components/risk-box.vue", '<div class="box">Nothing more</div>\n');
    await page.waitForFunction(() => document.querySelector(".sk-paged .box")?.textContent === "Nothing more");
    await says(/\.chart isn't in the report any more/);
    // Somebody takes it back.
    write("components/risk-box.vue", BOX);
    await vi.waitFor(async () => expect(await selected()).toBe(".chart"), later);
    expect(await select(".chart")).toContain("components/risk-box.vue:2:3");
  });
});

describe.skipIf(!hasChrome)("the view with components", () => {
  it("has the inspector too, without pages", async () => {
    await page.locator('::-p-aria([name="Components"][role="tab"])').click({ delay: 100 });
    await page.locator('nav[aria-label="Components"] ::-p-text(Risk box)').click({ delay: 100 });
    const at = await (await page.waitForSelector(".sk-doc .chart"))!.boundingBox();
    await page.mouse.click(at!.x + 3, at!.y + 3, { delay: 100 });
    await says(/components\/risk-box\.vue:2:3/);
    expect(await pane()).toContain("There are no pages here");
    expect(await pane()).toMatch(/Size \S+ × 63\.4 mm/);
  });
});
