import type { Page } from "@playwright/test";
import { test, expect, isMobile } from "./fixtures";
import { apiAs, engagementIds, everyPage, goInApp } from "./helpers";

// Every page can be read, in the light and in the dark. Text that somebody writes is easily
// forgotten: it has the colours of the report, which is always on white paper.

const LEFT_OUT = /^(login|new-password|second-step|oauth|shared|print|settings\.vue$|plugins|settings\/plugins\/\[id\]|engagements\/\[id\]\.vue$|engagements\/\[id\]\/plugins)/;

/** Text that hardly differs from what lies behind it: its contrast, the text, and what it is. */
const unreadable = (page: Page) =>
  page.evaluate(() => {
    const one = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (color: string) => {
      one.clearRect(0, 0, 1, 1);
      one.fillStyle = color;
      one.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = one.getImageData(0, 0, 1, 1).data;
      return { rgb: [r!, g!, b!], a: a! / 255 };
    };
    const over = (top: { rgb: number[]; a: number }, under: number[]) => top.rgb.map((v, i) => v * top.a + under[i]! * (1 - top.a));
    const light = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const found: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    while (texts.nextNode()) {
      const el = texts.currentNode.parentElement!;
      const text = texts.currentNode.textContent!.trim();
      if (!text || seen.has(el) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      seen.add(el);
      // What can't be used now is meant to be faint, and the cover of a report has a picture or a colour of its own behind it.
      if (el.closest("svg, [disabled], [data-disabled], [aria-disabled=true], .sr-only, [class*=sk-cover], .sk-watermark")) continue;
      const { width, height } = el.getBoundingClientRect();
      if (width < 2 || height < 2) continue;
      const color = rgba(getComputedStyle(el).color);
      const behind: { rgb: number[]; a: number }[] = [];
      let picture = color.a < 0.05;
      for (let e: Element | null = el; e && !picture; e = e.parentElement) {
        const style = getComputedStyle(e);
        picture = style.backgroundImage !== "none";
        color.a *= Number(style.opacity);
        behind.unshift(rgba(style.backgroundColor));
        if (behind[0]!.a > 0.99) break;
      }
      if (picture) continue;
      const back = behind.reduce((under, layer) => over(layer, under), [255, 255, 255]);
      const [a, b] = [light(over(color, back)), light(back)].sort((x, y) => y - x);
      const contrast = (a! + 0.05) / (b! + 0.05);
      if (contrast < 3) found.push(`${contrast.toFixed(1)} "${text.slice(0, 40)}" ${el.className || el.tagName}`);
    }
    return found;
  });

test("every page can be read, in the light and in the dark", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The same colours");
  test.setTimeout(180_000);
  const api = await apiAs(playwright, baseURL!, "admin");
  const places = await everyPage(api, (await engagementIds(api))["PT-26-016"]!, LEFT_OUT);
  await api.dispose();

  const look = async (what: string) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(300);
      expect.soft(await unreadable(page), `${what}, ${colorScheme}`).toEqual([]);
    }
  };
  await page.goto("/");
  for (const to of places) {
    await goInApp(page, to);
    await page.waitForTimeout(500);
    await look(to);
  }
  await goInApp(page, "/library/snippets");
  await page.getByRole("button", { name: "Grey-box approach" }).click();
  await expect(page.locator(".sk-ed-content")).toBeVisible();
  await look("a snippet");
});
