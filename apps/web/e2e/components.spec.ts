import type { APIRequestContext } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// The Components page: what the organisation has made, what comes with its
// themes and what is built in, each shown beside the list as it is chosen.

const name = `Mossgate ${Date.now()}`;
let admin: APIRequestContext;
let theme: { id: string };
test.beforeAll(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  theme = await (await admin.post("/api/themes", { data: { name } })).json();
  const { draft } = await (await admin.get(`/api/themes/${theme.id}`)).json();
  draft.code = {
    templates: {},
    styles: "",
    settings: { groups: [{ title: "Look", fields: [{ key: "accent", label: "Accent", type: "color", default: "#0f766e" }] }] },
    components: {
      "severity-summary": { template: `<p>{{ component.total }} altogether</p>`, css: "" },
      "open-work": { label: "Open work", description: "What is left to fix.", icon: "flag", inline: false, args: [{ key: "heading", label: "Heading", kind: "text", default: "Still open" }], template: `<p>{{ heading }}: {{ report.findings.length }}</p>`, css: "" },
      "in-its-color": { label: "In its color", description: "", icon: "palette", inline: false, args: [], template: `<p :style="{ color: s.accent }">Accent</p>`, css: "" },
    },
  };
  for (const r of [await admin.patch(`/api/themes/${theme.id}`, { data: { draft } }), await admin.post(`/api/themes/${theme.id}/publish`, { data: {} })]) expect(r.ok(), await r.text()).toBe(true);
});
test.afterAll(async () => {
  await admin.post(`/api/themes/${theme.id}/archive`, { data: { archived: true } });
});

test("a component is tried out beside the list, in any theme and with other findings", async ({ page, isMobile }) => {
  await page.goto("/library/components?from=builtin");
  await page.getByRole("button", { name: "Severity summary", exact: true }).click();
  const preview = isMobile ? page.getByRole("dialog") : page.getByRole("complementary", { name: "Preview" });
  const paper = preview.getByRole("group", { name: "Preview" });
  await expect(paper).toContainText("Total");
  await expect(paper).toContainText("5");
  await preview.getByRole("combobox", { name: "Sample data" }).click();
  await page.getByRole("option", { name: "No findings" }).click();
  await expect(paper).not.toContainText("5");

  await preview.getByRole("combobox", { name: "Theme" }).click();
  await page.getByRole("option", { name, exact: true }).click();
  await expect(paper).toContainText("0 altogether");
  await expect(page).toHaveURL(/component=severity-summary/);
  await expectNoHorizontalOverflow(page);
});

test("what a theme replaces is compared with the built-in one, and its own are copied", async ({ page, isMobile }) => {
  test.skip(isMobile, "The same in the sheet");
  await page.goto("/library/components?from=theme");
  const group = page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(group.getByRole("listitem")).toHaveCount(3);
  await group.getByRole("button", { name: "Severity summary", exact: true }).click();
  const preview = page.getByRole("complementary", { name: "Preview" });
  const paper = preview.getByRole("group", { name: "Preview" });
  await expect(paper).toContainText("5 altogether");
  await preview.getByText("Built in", { exact: true }).click();
  await expect(paper).not.toContainText("altogether");
  await expect(paper).toContainText("Critical");

  await group.getByRole("button", { name: "Open work", exact: true }).click();
  await expect(preview.getByText("<theme-open-work />")).toBeVisible();
  await preview.getByRole("button", { name: "Properties" }).click();
  await preview.getByLabel("Heading").fill("Left");
  await expect(paper).toContainText("Left: 5");
  await preview.getByRole("button", { name: "Copy to organisation" }).click();
  await page.waitForURL(/\/library\/components\/[^?]+$/);
  const id = page.url().split("/").at(-1)!;
  try {
    await expect(page.getByRole("complementary", { name: "Component preview" }).locator(".sk-prose")).toContainText("Still open: 4");
  } finally {
    await admin.delete(`/api/components/${id}`);
  }
});

test("what a theme replaces can be copied, and what needs its theme says what it needs", async ({ page, isMobile }) => {
  test.skip(isMobile, "The same in the sheet");
  await page.goto("/library/components?from=theme");
  const group = page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const preview = page.getByRole("complementary", { name: "Preview" });
  await group.getByRole("button", { name: "In its color", exact: true }).click();
  await preview.getByRole("button", { name: "Copy to organisation" }).click();
  const why = page.getByRole("dialog", { name: "This component needs its theme" });
  await expect(why.getByRole("listitem")).toContainText("Accent");
  await expect(why.getByRole("link", { name: "Edit in theme" })).toHaveAttribute("href", `/settings/themes/${theme.id}?component=in-its-color`);
  await why.getByRole("button", { name: "Cancel" }).click();

  // The numbers come along, though the library has no component to replace.
  await group.getByRole("button", { name: "Severity summary", exact: true }).click();
  await preview.getByRole("button", { name: "Copy to organisation" }).click();
  await page.waitForURL(/\/library\/components\/[^?]+$/);
  const id = page.url().split("/").at(-1)!;
  try {
    await expect(page.getByRole("complementary", { name: "Component preview" }).locator(".sk-prose")).toContainText("4 altogether");
  } finally {
    await admin.delete(`/api/components/${id}`);
  }
});

test("somebody who writes findings sees the components without the buttons to change them", async ({ playwright, baseURL }) => {
  const tester = await apiAs(playwright, baseURL!, "tester");
  expect((await tester.get("/api/components/themes")).ok()).toBe(true);
  expect((await tester.get(`/api/components/themes/${theme.id}/open-work`)).status()).toBe(403);
  const owner = await apiAs(playwright, baseURL!, "owner");
  expect((await owner.get("/api/components/themes")).status()).toBe(403);
});
