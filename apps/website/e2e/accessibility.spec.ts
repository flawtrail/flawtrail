import { globSync } from "node:fs";
import type { Page } from "@playwright/test";
import { COMPUTER, expect, faults, PHONE, resize, test, turn, writeNoTime } from "./fixtures";

// Every page as WCAG 2.2 at level AA asks for it, as far as a program can tell: in light and
// dark, on a computer and on a phone. What only somebody at a keyboard notices is in
// by-keyboard.spec.ts. A new page is here by itself. A new menu or dialog needs a line in OPEN.

const BUILT = ".output/public";
const pages = globSync("**/*.html", { cwd: BUILT })
  .map((f) => `/${f.replaceAll("\\", "/").replace(/(^|\/)index\.html$/, "")}`)
  // The file that a host shows for an address that doesn't exist. Those are below.
  .filter((p) => p !== "/404.html")
  .concat("/nowhere", "/no/nowhere")
  .sort();

test("there are pages to test", () => {
  expect(pages.length, `pages in ${BUILT}. Build the website first`).toBeGreaterThan(50);
});

for (const path of pages) {
  test(`${path} works for everybody`, async ({ reader: page, baseURL }) => {
    await page.setViewportSize(COMPUTER);
    await page.goto(baseURL + path);
    const found: string[] = [];
    const look = async (where: string) => found.push(...(await faults(page)).map((f) => `${where}: ${f}`));
    await turn(page, "light");
    await look("Light, on a computer");
    await turn(page, "dark");
    await look("Dark, on a computer");
    await resize(page, PHONE);
    await look("Dark, on a phone");
    await turn(page, "light");
    await look("Light, on a phone");
    // As narrow as a window of 1280 pixels is at 400 %.
    await resize(page, { width: 320, height: 640 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) found.push(`In a window 320 pixels wide, the page goes ${over} pixels to the side. Let what is too wide scroll by itself, or break.`);
    expect(found.join("\n\n"), path).toBe("");
  });
}

const press = (name: string | RegExp) => (page: Page) => page.getByRole("button", { name }).first().click();
/** What isn't there until somebody asks for it. */
const OPEN: { name: string; path: string; phone?: true; open: (page: Page) => Promise<unknown>; there: (page: Page) => ReturnType<Page["locator"]> }[] = [
  { name: "the menu on a phone", path: "/", phone: true, open: press("Menu"), there: (page) => page.getByRole("dialog", { name: "Menu" }) },
  { name: "the menu on a phone in Norwegian", path: "/no", phone: true, open: press("Meny"), there: (page) => page.getByRole("dialog", { name: "Meny" }) },
  {
    name: "the search with something found", path: "/no",
    open: async (page) => { await press("Søk")(page); await page.getByRole("combobox").fill("backup"); },
    there: (page) => page.getByRole("option").first(),
  },
  {
    name: "the search with nothing found", path: "/docs", phone: true,
    open: async (page) => { await press("Search")(page); await page.getByRole("combobox").fill("qqqxyz"); },
    there: (page) => page.getByRole("status").filter({ hasText: "qqqxyz" }),
  },
  { name: "the ways to copy a guide", path: "/docs/agents", open: press("More ways to copy"), there: (page) => page.getByRole("link", { name: "Open as Markdown" }) },
  { name: "a picture shown large", path: "/", open: press(/^Show it large/), there: (page) => page.getByRole("dialog", { name: "Picture" }) },
  { name: "the film while it plays", path: "/", open: press(/^Play: /), there: (page) => page.getByRole("button", { name: "Pause" }) },
  { name: "the text of the film", path: "/no", open: (page) => page.locator("summary", { hasText: "Les" }).first().click(), there: (page) => page.getByRole("button", { name: /spill av fra/i }).first() },
  { name: "the choices in a sentence", path: "/plugins/custom", open: (page) => page.getByRole("combobox").first().click(), there: (page) => page.getByRole("option").first() },
  { name: "the colour picker", path: "/custom-report-template", open: press("Another colour"), there: (page) => page.getByRole("dialog", { name: "Another colour" }) },
  { name: "another tool in the terminal", path: "/features/your-own-tools", open: press("Import a scan"), there: (page) => page.getByRole("button", { name: "Import a scan", pressed: true }) },
  { name: "a retest of a missing page", path: "/nowhere", open: press(/retest/i), there: (page) => page.locator("main").getByText("Still not here") },
  { name: "a time that isn't one", path: "/", open: writeNoTime, there: (page) => page.getByText("That isn't a time.") },
];

for (const { name, path, phone, open, there } of OPEN) {
  test(`${name} works for everybody`, async ({ reader: page, baseURL }) => {
    await page.setViewportSize(phone ? PHONE : COMPUTER);
    await page.goto(baseURL + path);
    await open(page);
    await expect(there(page)).toBeVisible();
    const found: string[] = [];
    for (const mode of ["light", "dark"] as const) {
      await turn(page, mode);
      // What floats above the page is in none of its parts, and isn't meant to be.
      found.push(...(await faults(page, ["region"])).map((f) => `${mode}: ${f}`));
    }
    expect(found.join("\n\n"), name).toBe("");
  });
}
