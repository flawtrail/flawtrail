import { test as base, expect, type Locator, type Page } from "@playwright/test";

// - page.goto / page.reload wait until Vue has hydrated the page, so clicks
//   reach working controls instead of server-rendered HTML.
// - A test fails on any uncaught page error, console error, Vue warning
//   (unresolved components, bad props, hydration mismatches) or Flawtrail
//   warning (unknown icons).
// - A click holds the button down for a tenth of a second, as a hand does. What
//   moves or closes in that time makes it miss.
export const test = base.extend<{ problems: string[] }>({
  page: async ({ page }, use) => {
    const hydrated = () => page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args) => {
      const r = await goto(...args);
      await hydrated();
      return r;
    };
    page.reload = async (...args) => {
      const r = await reload(...args);
      await hydrated();
      return r;
    };
    pressLikeAHand(page);
    await use(page);
  },
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        const text = m.text();
        // The last one is Nuxt's own overlay over an error page while developing.
        if (m.type() === "error" && !/Failed to load resource|favicon|Blocked script execution in 'about:blank'/.test(text)) problems.push(`console: ${text.split("\n")[0]}`);
        if (m.type() === "warning" && text.startsWith("[Vue warn]")) problems.push(`vue: ${text.split("\n").slice(0, 3).join(" | ")}`);
        if (m.type() === "warning" && text.startsWith("[flawtrail]")) problems.push(text);
      });
      await use(problems);
      expect(problems, "page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** For every page: they share what a locator can do. */
function pressLikeAHand(page: Page) {
  const locators = Object.getPrototypeOf(page.locator("html")) as Locator & { byHand?: true };
  if (locators.byHand) return;
  const click = locators.click;
  locators.byHand = true;
  locators.click = function (options) {
    return click.call(this, { delay: 100, ...options });
  };
}

/**
 * Nothing scrolls sideways unless it was built to (wide tables, tab strips
 * marked overflow-x-auto). The app shell clips overflow and pages scroll
 * inside their own containers, so this checks every scroll container rather
 * than the document.
 */
export async function expectNoHorizontalOverflow(page: Page) {
  const offenders = await page.evaluate(() => {
    const deliberate = /(^|\s)(overflow-x-auto|overflow-auto|overflow-x-scroll|cm-scroller|sk-code-sample|ProseMirror)(\s|$)/;
    const out: string[] = [];
    for (const el of [document.documentElement, ...document.querySelectorAll("body *")]) {
      if (el.scrollWidth <= el.clientWidth + 1 || el.clientWidth === 0) continue;
      const x = getComputedStyle(el).overflowX;
      const scrolls = el === document.documentElement ? x !== "hidden" && x !== "clip" : x === "auto" || x === "scroll";
      if (!scrolls || deliberate.test(el.getAttribute("class") ?? "")) continue;
      out.push(`<${el.tagName.toLowerCase()} class="${(el.getAttribute("class") ?? "").slice(0, 70)}"> ${el.scrollWidth}px in ${el.clientWidth}px`);
    }
    return out;
  });
  expect(offenders, "containers that scroll sideways").toEqual([]);
}

/** Waits until Vue has hydrated the page (for pages not made by the fixture). */
export const hydrated = (page: Page) => page.locator("html[data-hydrated]").waitFor({ state: "attached" });

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

/** Writes the days in a calendar that was just opened. It takes the focus once it has found its place, and what is written before that is lost. */
export async function writeDays(calendar: Locator, first: string, last?: string) {
  await expect.poll(() => calendar.evaluate((e) => e.contains(document.activeElement))).toBe(true);
  await calendar.getByLabel(/^(Date|Start date)/).fill(first);
  if (last !== undefined) await calendar.getByLabel("End date").fill(last);
}
