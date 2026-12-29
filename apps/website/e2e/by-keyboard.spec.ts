import type { Locator, Page } from "@playwright/test";
import { expect, PHONE, resize, test, writeNoTime } from "./fixtures";

// The website without a mouse, and what somebody hears who doesn't see it: where the focus
// goes, what is said when something happens, and what a person can stop or send away.

const focused = (page: Page) => page.locator(":focus");
const film = (page: Page, name = "The product film") => page.getByRole("region", { name });

test("the first Tab leads past the menus", async ({ page }) => {
  await page.goto("/pricing");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await focused(page).evaluate((e) => !!e.closest("main"))).toBe(true);
});

test("after a page change the focus is on the new page, and its name is said", async ({ page }) => {
  await page.goto("/");
  await page.locator("main").getByRole("link", { name: "Everything it can do" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/features$/);
  await expect(page.locator("main")).toBeFocused();
  await expect(page.locator(".nuxt-route-announcer")).toHaveText(await page.title());
});

test("the menu on a phone takes the focus, and closes behind it", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Menu", exact: true });
  const menu = page.getByRole("dialog", { name: "Menu" });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(menu.getByRole("button", { name: "Close the menu" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press("Enter");
  await menu.getByRole("link").last().focus();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(menu, "the page has the focus, so it can't lie under the menu").toBeHidden();
});

test("the search says how much it found, and gives the focus back", async ({ page }) => {
  await page.goto("/no");
  const button = page.getByRole("button", { name: "Søk", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  // The guides are in English, and so is what the search says.
  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog).toHaveAttribute("lang", "en");
  await page.keyboard.type("backup");
  await expect(dialog.getByRole("status")).toHaveText(/\d+ matches/);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("a picture shown large takes the focus and gives it back", async ({ page }) => {
  await page.goto("/");
  const small = page.getByRole("button", { name: /^Show it large/ }).first();
  await small.focus();
  await page.keyboard.press("Enter");
  const large = page.getByRole("dialog", { name: "Picture", exact: true });
  await expect(large.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(large).toBeHidden();
  await expect(small).toBeFocused();
});

test("a choice is as large as what stands for it", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("/");
  const size = async (l: Locator) => {
    const { width, height } = (await l.boundingBox())!;
    return [Math.round(width), Math.round(height)];
  };
  for (const name of ["Nordic", /^What do we do with all/]) {
    const radio = page.getByRole("radio", { name });
    await radio.scrollIntoViewIfNeeded();
    expect(await size(radio), `${name}`).toEqual(await size(page.locator("label").filter({ has: radio })));
  }
});

test("a time that isn't one is said to be wrong", async ({ page }) => {
  await page.goto("/features/activity-log");
  const time = await writeNoTime(page);
  const said = page.getByText("That isn't a time. Write it like 12:34.");
  await expect(said).toBeVisible();
  await expect(time).toHaveValue("12:34");
  await expect(time).toHaveAccessibleDescription("That isn't a time. Write it like 12:34.");
  await time.fill("9.30");
  await time.press("Tab");
  await expect(said).toBeHidden();
  await expect(time).toHaveValue("09:30");
});

test("a copied command is said to be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/self-host");
  const copy = page.getByRole("button", { name: /^Copy: / }).first();
  await copy.click();
  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeAttached();
  await expect(copy, "its name stays, so nobody loses it").toBeFocused();
});

test("the assistant writes for less than five seconds, and the focus stays on its button", async ({ page }) => {
  await page.clock.install();
  await page.goto("/features/findings");
  const again = page.getByRole("button", { name: "Write it again" });
  await again.focus();
  await expect(again).toBeInViewport();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Writing" })).toBeFocused();
  await page.clock.runFor(4900);
  await expect(again).toBeFocused();
});

test("the film waits for somebody, and can be stopped", async ({ page }) => {
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const video = film(page).locator("video");
  await video.scrollIntoViewIfNeeded();
  const paused = () => video.evaluate((v: HTMLVideoElement) => v.paused);
  expect(await paused()).toBe(true);
  await page.getByRole("button", { name: /^Play: / }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(paused).toBe(false);
  await film(page).getByRole("button", { name: "Pause" }).click();
  await expect.poll(paused).toBe(true);
});

test("what stands above the film's line can be pointed at, and sent away", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Play: / }).click();
  await film(page).getByRole("button", { name: "Pause" }).click();
  const line = film(page).getByRole("slider", { name: "Time" });
  const { x, y, width, height } = (await line.boundingBox())!;
  const note = film(page).locator("p[aria-hidden]").filter({ hasText: /^\d:\d\d/ });
  await page.mouse.move(x + width / 2, y + height / 2);
  await expect(note).toBeVisible();
  const at = (await note.boundingBox())!;
  // Slowly, as somebody goes there who sees the page enlarged.
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 12 });
  await expect(note).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
});

test("the film speaks the language of the page", async ({ page }) => {
  await page.goto("/no");
  await page.getByRole("button", { name: /^Spill av: / }).click();
  const player = film(page, "Produktfilmen");
  await player.getByRole("button", { name: "Pause" }).click();
  await expect(player.getByRole("button", { name: "Spill av" })).toBeVisible();
  await expect(player.getByRole("slider", { name: "Lydstyrke" })).toBeAttached();
  await expect(player.getByRole("button", { name: "Fullskjerm" })).toBeVisible();
});

test("nothing is cut off when somebody spaces the text out", async ({ page }) => {
  for (const path of ["/", "/no", "/nowhere", "/docs", "/features/findings", "/features/activity-log"]) {
    await page.goto(path);
    // What WCAG 1.4.12 asks a page to stand.
    await page.addStyleTag({ content: "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }" });
    // The narrowest there is, and from where the menus stand beside each other.
    for (const width of [320, PHONE.width, 1024, 1280]) {
      await resize(page, { width, height: 800 });
      const cut = await page.evaluate(() => [
        ...(document.documentElement.scrollWidth > innerWidth ? ["the page goes to the side"] : []),
        ...[...document.querySelectorAll<HTMLElement>("header span, main button span, main li span")].filter((e) => e.checkVisibility() && !e.closest("[aria-hidden=true], .sr-only") && getComputedStyle(e).overflowX === "hidden" && e.scrollWidth > e.clientWidth).map((e) => e.innerText),
      ]);
      expect(cut, `${path}, ${width} pixels wide`).toEqual([]);
    }
  }
});
