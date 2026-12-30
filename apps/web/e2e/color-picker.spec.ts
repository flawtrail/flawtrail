import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// Choosing a colour in the theme designer, with the keyboard, by writing it and by dragging.

const START = { primary: "#1f5a6e", text: "#232b30", muted: "#5e676d", background: "#ffffff" };
let admin: APIRequestContext;
let id = "";

test.beforeEach(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  // Themes can't be deleted, only archived: use the one an earlier run left.
  const name = "E2E colours";
  const old = ((await (await admin.get("/api/themes?archived=1")).json()) as { id: string; name: string }[]).find((t) => t.name === name);
  if (old) await admin.post(`/api/themes/${old.id}/archive`, { data: { archived: false } });
  id = old?.id ?? ((await (await admin.post("/api/themes", { data: { name, preset: "nordic" } })).json()) as { id: string }).id;
  const { draft } = (await (await admin.get(`/api/themes/${id}`)).json()) as { draft: { colors: object } };
  const r = await admin.patch(`/api/themes/${id}`, { data: { draft: { ...draft, colors: { ...draft.colors, ...START } } } });
  expect(r.ok(), await r.text()).toBe(true);
});
test.afterEach(async () => {
  await admin.post(`/api/themes/${id}/archive`, { data: { archived: true } });
  await admin.dispose();
});

const saved = async (color: string) => ((await (await admin.get(`/api/themes/${id}`)).json()) as { draft: { colors: Record<string, string> } }).draft.colors[color];
/** The button with the colour on it, by what the colour is for. */
const swatch = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}, #`) });

async function openColours(page: Page) {
  await page.goto(`/settings/themes/${id}`);
  if (isMobile(page)) {
    await page.getByRole("combobox", { name: "Section" }).click();
    await page.getByRole("option", { name: "Colours" }).click();
  } else await page.getByRole("navigation", { name: "Theme sections" }).getByRole("button", { name: "Colours" }).click();
  await expect(swatch(page, "Primary")).toHaveAccessibleName("Primary, #1f5a6e");
}

test("a colour is chosen with the keyboard alone", async ({ page }) => {
  await openColours(page);
  const button = swatch(page, "Primary");
  await button.focus();
  await button.press("Enter");
  const panel = page.getByRole("dialog", { name: "Primary", exact: true });
  const area = panel.getByRole("slider", { name: "Primary, saturation and brightness" });
  await expect(area).toBeFocused();
  await expect(area).toHaveAttribute("aria-valuetext", "#1f5a6e, saturation 72 %, brightness 43 %");

  // Shift takes ten at a time.
  await area.press("ArrowRight");
  await expect(area).toHaveAttribute("aria-valuetext", /saturation 73 %, brightness 43 %/);
  await area.press("Shift+ArrowUp");
  await expect(area).toHaveAttribute("aria-valuetext", /saturation 73 %, brightness 53 %/);
  // All the way down it is black, and still remembers which hue it came from.
  for (let i = 0; i < 6; i++) await area.press("Shift+ArrowDown");
  await expect(area).toHaveAttribute("aria-valuetext", "#000000, saturation 73 %, brightness 0 %");
  const hue = panel.getByRole("slider", { name: "Hue" });
  await expect(hue).toHaveAttribute("aria-valuetext", "195°");
  for (let i = 0; i < 6; i++) await area.press("Shift+ArrowUp");
  await expect(hue).toHaveAttribute("aria-valuetext", "195°");

  // Tab goes through everything and around.
  await area.press("Shift+Tab");
  await expect(panel.getByRole("group", { name: "This theme" }).getByRole("button").last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(area).toBeFocused();
  while (!(await hue.evaluate((el) => el === document.activeElement))) await page.keyboard.press("Tab");
  await hue.press("Home");
  await expect(hue).toHaveAttribute("aria-valuetext", "0°");
  await expect(panel.getByRole("textbox", { name: "Colour code" })).toHaveValue(/^#99/);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveAccessibleName(/^Primary, #99/);
  await expect.poll(() => saved("primary")).toMatch(/^#99/);
});

test("a colour is written as hex, RGB and HSL, or pasted", async ({ page }) => {
  await openColours(page);
  await swatch(page, "Primary").click();
  const panel = page.getByRole("dialog", { name: "Primary", exact: true });
  const code = panel.getByRole("textbox", { name: "Colour code" });
  for (const [typed, color] of [["rgb(91 63 214)", "#5b3fd6"], ["53d", "#5533dd"], ["hsl(0, 100%, 25%)", "#800000"], ["0F6E75", "#0f6e75"]] as const) {
    await code.fill(typed);
    await code.press("Enter");
    await expect(code).toHaveValue(color);
    await expect(swatch(page, "Primary")).toHaveAccessibleName(`Primary, ${color}`);
  }
  await code.fill("sort of blue");
  await code.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText("Enter a colour like #5b3fd6, rgb(91 63 214) or hsl(251 65% 54%).");

  await panel.getByText("RGB", { exact: true }).click();
  await expect(panel.getByRole("spinbutton", { name: "Green" })).toHaveValue("110");
  await panel.getByRole("spinbutton", { name: "Red" }).fill("255");
  await expect(swatch(page, "Primary")).toHaveAccessibleName("Primary, #ff6e75");
  // More than there is becomes the most there is.
  await panel.getByRole("spinbutton", { name: "Blue" }).fill("999");
  await expect(panel.getByRole("spinbutton", { name: "Blue" })).toHaveValue("255");
  await panel.getByText("HSL", { exact: true }).click();
  await panel.getByRole("spinbutton", { name: "Lightness" }).fill("20");
  await expect(panel.getByRole("spinbutton", { name: "Lightness" })).toHaveValue("20");
  await expect(panel.getByRole("spinbutton", { name: "Hue" })).toHaveValue("300");
  // A whole colour also goes into a field for a number.
  await panel.getByRole("spinbutton", { name: "Hue" }).evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "#5b3fd6");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(swatch(page, "Primary")).toHaveAccessibleName("Primary, #5b3fd6");
  await expect(panel.getByRole("spinbutton", { name: "Hue" })).toHaveValue("251");
  await expect(panel).toContainText("White text is easiest to read on it");
  await expect(panel).toContainText("Contrast 6.7, enough for text");
  await expect.poll(() => saved("primary")).toBe("#5b3fd6");

  await panel.getByRole("button", { name: "Reset to #1f5a6e" }).click();
  await expect(swatch(page, "Primary")).toHaveAccessibleName("Primary, #1f5a6e");
  await panel.getByRole("group", { name: "This theme" }).getByRole("button", { name: START.text }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => saved("primary")).toBe(START.text);

  // The field takes the same, and what was used is offered for the next colour.
  const field = page.getByLabel("Links, colour code");
  await field.fill("rgb(200, 80, 20)");
  await field.press("Enter");
  await expect(field).toHaveValue("#c85014");
  await swatch(page, "Accent").click();
  await expect(page.getByRole("dialog", { name: "Accent" }).getByRole("group", { name: "Used lately" }).getByRole("button")).toHaveAccessibleName("#c85014");
});

test("it says whether text can be read against what it is seen with", async ({ page }) => {
  await openColours(page);
  await swatch(page, "Secondary text").click();
  const panel = page.getByRole("dialog", { name: "Secondary text" });
  await expect(panel).toContainText("Against the page");
  await expect(panel).toContainText("Contrast 5.7, enough for text");
  const code = panel.getByRole("textbox", { name: "Colour code" });
  await code.fill("#8a8fa3");
  await code.press("Enter");
  await expect(panel).toContainText("Contrast 3.2, only for large text");
  await code.fill("#c6cada");
  await code.press("Enter");
  await expect(panel).toContainText("Contrast 1.6, too little for text");
  await page.keyboard.press("Escape");
  await swatch(page, "Page").click();
  await expect(page.getByRole("dialog", { name: "Page", exact: true })).toContainText("Against the body text");
});

/** Where on the screen a share of something is. */
async function at(target: Locator, x: number, y: number) {
  const b = (await target.boundingBox())!;
  return [b.x + b.width * x, b.y + b.height * y] as const;
}

test("one drag is one step to undo, and one outside closes nothing", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "With a mouse");
  await openColours(page);
  await swatch(page, "Primary").click();
  const panel = page.getByRole("dialog", { name: "Primary", exact: true });
  const area = panel.locator('[data-part="area"]');
  const button = swatch(page, "Primary");

  // Starts inside, stops to look, and is let go far outside.
  await page.mouse.move(...(await at(area, 0.5, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(area, 0.7, 0.3)), { steps: 5 });
  await page.waitForTimeout(1000);
  await page.mouse.move(...(await at(area, 0.9, 0.2)), { steps: 5 });
  await page.waitForTimeout(1000);
  await page.mouse.move(1300, 700, { steps: 5 });
  await page.mouse.up();
  await expect(panel).toBeVisible();
  await expect(button).toHaveAccessibleName("Primary, #000000");
  await page.waitForTimeout(900);

  // Written, and after a moment dragged along the hue: a step each.
  await panel.getByRole("textbox", { name: "Colour code" }).fill("#336699");
  await panel.getByRole("textbox", { name: "Colour code" }).press("Enter");
  await page.waitForTimeout(900);
  const hue = panel.locator('[data-part="channel-slider"]');
  await page.mouse.move(...(await at(hue, 0.55, 0.5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(hue, 0.1, 0.5)), { steps: 8 });
  await page.mouse.up();
  await expect(button).not.toHaveAccessibleName("Primary, #336699");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(button).toHaveAccessibleName("Primary, #336699");
  await expect(panel).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(button).toHaveAccessibleName("Primary, #000000");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(button).toHaveAccessibleName("Primary, #1f5a6e");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();

  // Outside: a drag leaves it open, a click closes it.
  const [x, y] = await at(page.getByRole("region", { name: "Preview" }), 0.5, 0.6);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(panel).toBeVisible();
  await page.mouse.click(x, y);
  await expect(panel).toBeHidden();
});

test("on a phone it fits, has room for a finger and keeps the page still", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "With a finger");
  await openColours(page);
  await swatch(page, "Primary").tap();
  const panel = page.getByRole("dialog", { name: "Primary", exact: true });
  await expect(panel).toBeInViewport({ ratio: 1 });
  // It grows a little while it opens.
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await expectNoHorizontalOverflow(page);
  const small = await panel.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('button, input:not([type="radio"]), [data-scope="segment-group"][data-part="item"], [data-part="channel-slider"]')].flatMap((n) => {
      const { width, height } = (n.closest("label.sk-input") ?? n).getBoundingClientRect();
      return width < 44 || height < 44 ? [`${n.getAttribute("aria-label") ?? n.textContent} ${width}x${height}`] : [];
    }),
  );
  expect(small, "smaller than 44 px").toEqual([]);

  const scrolled = () => page.evaluate(() => [...document.querySelectorAll("*")].reduce((sum, e) => sum + e.scrollTop, 0));
  const before = await scrolled();
  const cdp = await page.context().newCDPSession(page);
  const area = panel.locator('[data-part="area"]');
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: (readonly [number, number])[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  await touch("touchStart", [await at(area, 0.5, 0.9)]);
  for (const y of [0.7, 0.5, 0.3, 0]) await touch("touchMove", [await at(area, 1, y)]);
  await touch("touchEnd", []);
  await expect(panel.getByRole("slider", { name: "Primary, saturation and brightness" })).toHaveAttribute("aria-valuetext", /saturation 100 %, brightness 100 %/);
  expect(await scrolled()).toBe(before);
  await expect(panel).toBeVisible();
});

for (const [label, colors] of [
  // Black or white text on it: one of them can always be read.
  ["Primary", ["#5b3fd6", "#ff6e75", "#ffffff", "#000000", "sort of blue", "#8a8fa3"]],
  // Against the page: enough for text, only for large text, and too little.
  ["Secondary text", ["#232b30", "#8a8fa3", "#c6cada", "sort of blue", "#5e676d"]],
] as const) {
  test(`nothing in the panel moves while it says something else about the contrast: ${label}`, async ({ page }) => {
    await openColours(page);
    await swatch(page, label).click();
    const panel = page.getByRole("dialog", { name: label, exact: true });
    const code = panel.getByRole("textbox", { name: "Colour code" });
    const places = async () => {
      const all = await Promise.all([panel, panel.getByRole("group", { name: "This theme" }), code].map((l) => l.boundingBox()));
      return all.map((b) => [Math.round(b!.y), Math.round(b!.height)]);
    };
    // It grows a little as it opens.
    await expect(panel).toBeVisible();
    await panel.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const before = await places();
    for (const color of colors) {
      await code.fill(color);
      await code.press("Enter");
      if (color.startsWith("#")) await expect(swatch(page, label)).toHaveAccessibleName(`${label}, ${color}`);
      else await expect(panel.getByRole("alert")).toBeVisible();
      expect(await places(), color).toEqual(before);
    }
  });
}
