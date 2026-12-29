import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type Locator, type Page } from "@playwright/test";

// - page.goto waits until the page listens, so that a press reaches a button that works.
// - A click holds the button down for a tenth of a second, as a hand does.
// - `reader` is one page for many tests, for those that only look. A new one takes longer
//   than all there is to look at.
export const test = base.extend<object, { reader: Page }>({
  page: async ({ page }, use) => {
    listensAfterGoto(page);
    pressLikeAHand(page);
    await use(page);
  },
  reader: [
    async ({ browser }, use) => {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      listensAfterGoto(page);
      pressLikeAHand(page);
      await use(page);
      await page.close();
    },
    { scope: "worker" },
  ],
});
export { expect };

function listensAfterGoto(page: Page) {
  const goto = page.goto.bind(page);
  page.goto = async (...args) => {
    const answer = await goto(...args);
    await page.waitForFunction(() => (window as { useNuxtApp?: () => { isHydrating?: boolean } }).useNuxtApp?.().isHydrating === false);
    return answer;
  };
}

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

export const COMPUTER = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

/** Light or dark, as the system asks for it. */
export async function turn(page: Page, mode: "light" | "dark") {
  await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${mode}\\b`));
  // The colours fade over, if only for a thousandth of a second, and one after the other where a
  // part has them from the one around it. In between, any contrast can be wrong.
  await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.transitionProperty.includes("color") && a.playState === "running"));
}

/** Another size of the window, once everything has its place in it: that takes a moment too, as the colours do. */
export async function resize(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.waitForFunction(() => !document.getAnimations().some((a) => a.playState === "running"));
}

/** Writes something that isn't a time where the front page asks for one. */
export async function writeNoTime(page: Page) {
  const time = page.getByLabel("What time they say it was");
  // It listens from when it has been seen: then the drawing has the time that is written.
  await expect(async () => {
    await time.fill("12:34");
    await expect(page.locator("main").getByText("12:34").first()).toBeVisible({ timeout: 300 });
  }).toPass();
  await time.fill("later");
  await time.press("Tab");
  return time;
}

/** WCAG 2.2 at level AA, and what the makers of the tool advise beyond that. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** What is wrong with the page as it is now: the rule, the part of the page, and what to do. */
export async function faults(page: Page, without: string[] = []) {
  // It stays in the page after the first time, and to load it again takes as long as half a look.
  const there = await page.evaluate(() => "axe" in window);
  // Nothing on the website is in a frame, and without the check for them it is twice as fast.
  const axe = new AxeBuilder({ page, ...(there && { axeSource: "0" }) }).setLegacyMode().options({ resultTypes: ["violations"], preload: false });
  const { violations } = await axe.withTags(RULES).disableRules(without).analyze();
  return violations.map((v) => [`${v.id}: ${v.help}`, ...v.nodes.map((n) => `${n.html.replace(/\s+/g, " ").slice(0, 300)}\nat ${n.target.join(" ")}\n${n.failureSummary}`), `More: ${v.helpUrl}`].join("\n").replaceAll("\n", "\n  "));
}
