import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

// Whether everybody can use what is on the screen, as far as a machine can tell: axe, and a
// few names that it doesn't ask for. What it can't tell is in by-keyboard.spec.ts.

/** WCAG 2.2 A and AA, and what axe itself advises. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Groups of choices, tabs and tables that nobody hears the name of, and dialogs without a title. */
const nameless = (page: Page) =>
  page.evaluate(() => {
    // What names something can have its own name in aria-label, as a button with only an icon has.
    const said = (id: string | null) => (id ?? "").split(" ").map((i) => document.getElementById(i)).map((e) => e?.getAttribute("aria-label") || e?.textContent?.trim()).join("");
    return [...document.querySelectorAll("[role=radiogroup], [role=tablist], [role=toolbar], [role=dialog], table, fieldset")]
      .filter((e) => e.checkVisibility() && !e.closest("[inert], .sk-doc, .ProseMirror"))
      .filter((e) => !(e.getAttribute("aria-label") || said(e.getAttribute("aria-labelledby")) || e.querySelector(":scope > caption, :scope > legend")))
      .map((e) => `no-name: ${e.getAttribute("role") ?? e.tagName.toLowerCase()} needs an aria-label or an aria-labelledby: ${e.outerHTML.slice(0, 160)}`);
  });

async function axe(page: Page, only?: string[]) {
  const builder = new AxeBuilder({ page });
  if (only) builder.withRules(only);
  else builder.withTags(RULES);
  // An open menu or list lies on top of the page and has the focus: it belongs to no part of the page.
  if (await page.locator("[data-part=positioner] > [data-state=open]").count()) builder.disableRules("region");
  const { violations } = await builder.analyze();
  // A page of a report is shown as it is printed, only smaller, and its links with it. It can be made larger.
  const printed = await page.evaluate((links) => links.filter((l) => document.querySelector(l)?.closest(".sk-doc")), violations.filter((v) => v.id === "target-size").flatMap((v) => v.nodes.map((n) => n.target.join(" "))));
  return violations.flatMap((v) =>
    v.nodes.filter((n) => v.id !== "target-size" || !printed.includes(n.target.join(" "))).map((n) => `${v.id}: ${v.help}. ${n.target.join(" ")} ${n.html.slice(0, 160)}\n    ${n.failureSummary?.replace(/\s*\n\s*/g, " ")}\n    ${v.helpUrl.split("?")[0]}`),
  );
}

/** Looks at the page as it is now, in the light and in the dark. */
export async function expectUsable(page: Page, what: string) {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveClass(/light/);
  expect.soft([...(await axe(page)), ...(await nameless(page))], what).toEqual([]);
  // Only the colours are different then.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  // Chrome keeps some that are over on its list.
  await page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.playState !== "finished"));
  expect.soft(await axe(page, ["color-contrast"]), `${what}, in the dark`).toEqual([]);
}
