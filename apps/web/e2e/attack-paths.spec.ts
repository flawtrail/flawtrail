import type { APIRequestContext } from "@playwright/test";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Attack paths from the page where they are written to the report. Every test
// has an engagement of its own.
let api: APIRequestContext;
let id: string;
const titles = ["Login accepts any second factor", "Staff list readable without signing in"];

test.beforeEach(async ({ playwright, baseURL }) => {
  api = await apiAs(playwright, baseURL!, "admin");
  id = ((await (await api.post("/api/engagements", { data: { title: `Paths (e2e ${Date.now()})`, type: "web_app", systemIds: [] } })).json()) as { id: string }).id;
  for (const [i, title] of titles.entries()) await api.post(`/api/engagements/${id}/findings`, { data: { title, severity: i ? "low" : "critical" } });
});
test.afterEach(async () => {
  await api.delete(`/api/engagements/${id}`);
  await api.dispose();
});

test("a path is written, shown in the report and found again from its finding", async ({ page }) => {
  await page.goto(`/engagements/${id}/paths`);
  await page.getByRole("button", { name: "New path" }).click();
  const form = page.getByRole("form", { name: "New attack path" });
  await form.getByLabel("Name").fill("From the staff list to every account");
  await form.getByLabel("Step 1: what happens").fill("Collect the names of the staff");

  // Nothing is lost by saving too early, and it says what is missing.
  await form.getByRole("button", { name: "Add the path" }).click();
  await expect(form.getByText("Choose a finding, or say what happens here.")).toHaveCount(1);

  const pick = async (step: number, title: string) => {
    await form.getByRole("button", { name: new RegExp(`^Finding for step ${step}`) }).click();
    await page.getByPlaceholder("Search by title or ID").fill(title.slice(0, 12));
    await page.getByRole("option", { name: new RegExp(title) }).click();
    await expect(page.getByPlaceholder("Search by title or ID")).toHaveCount(0);
  };
  await pick(1, titles[1]!);
  // The severity follows the worst finding, until someone chooses it.
  await expect(form.getByRole("combobox", { name: "Severity as a whole" })).toContainText("Low");
  await pick(2, titles[0]!);
  await expect(form.getByRole("combobox", { name: "Severity as a whole" })).toContainText("Critical");
  await form.getByLabel("What it led to").fill("Access to every account");
  await expectNoHorizontalOverflow(page);
  await form.getByRole("button", { name: "Add the path" }).click();

  const path = page.getByRole("article", { name: "From the staff list to every account" });
  await expect(path.getByRole("listitem")).toHaveCount(2);
  await expect(path).toContainText("Access to every account");
  // A step without words of its own goes by the name of its finding.
  await expect(path.getByRole("listitem").nth(1)).toContainText(titles[0]!);
  await expectNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Add them to the report" }).click();
  await expect(page.getByText("Added to the report")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add them to the report" })).toHaveCount(0);
  const { sections } = (await (await api.get(`/api/engagements/${id}/report`)).json()) as { sections: { title: string }[] };
  const order = sections.map((s) => s.title);
  expect(order.indexOf("Attack paths")).toBe(order.indexOf("Findings") - 1);

  await path.getByRole("link", { name: new RegExp(titles[0]!) }).click();
  await page.getByRole("link", { name: /From the staff list to every account\s*Step 2 of 2/ }).click();
  await expect(path).toBeInViewport();
});

test("unsaved changes aren't lost, and paths can be moved, left out and deleted", async ({ page }) => {
  for (const title of ["First", "Second"]) {
    const r = await api.post(`/api/engagements/${id}/attack-paths`, { data: { title, severity: "high", steps: [{ title: "Knock on the door" }] } });
    expect(r.ok(), await r.text()).toBe(true);
  }
  await page.goto(`/engagements/${id}/paths`);
  const names = page.getByRole("article").getByRole("heading");
  const act = async (name: string, item: string) => {
    await page.getByRole("button", { name: `Actions for ${name}` }).click();
    // The menu before this one may still be fading out.
    await page.getByRole("menu", { name: `Actions for ${name}` }).getByRole("menuitem", { name: item }).click();
  };
  await act("Second", "Move up");
  await expect(names).toHaveText(["Second", "First"]);

  await act("First", "Leave out of the report");
  await expect(page.getByRole("article", { name: "First" })).toContainText("Not in the report");
  await page.getByRole("article", { name: "First" }).getByRole("button", { name: "Put in the report" }).click();
  await expect(page.getByText("Not in the report")).toHaveCount(0);

  await act("First", "Edit");
  await page.getByLabel("Name").fill("First, better");
  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep writing" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("First, better");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(names).toHaveText(["Second", "First, better"]);

  await act("Second", "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(names).toHaveText(["First, better"]);
});

test("whoever saves second is told, and keeps what they wrote", async ({ page }) => {
  const { id: path } = (await (await api.post(`/api/engagements/${id}/attack-paths`, { data: { title: "Shared", severity: "high", steps: [{ title: "One" }] } })).json()) as { id: string };
  await page.goto(`/engagements/${id}/paths`);
  await page.getByRole("button", { name: "Actions for Shared" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Name").fill("Mine");
  const { items } = (await (await api.get(`/api/engagements/${id}/attack-paths`)).json()) as { items: { updatedAt: string }[] };
  await api.put(`/api/attack-paths/${path}`, { data: { title: "Theirs", severity: "low", steps: [{ title: "Two" }], known: items[0]!.updatedAt } });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Somebody else changed this path" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Mine");
});
