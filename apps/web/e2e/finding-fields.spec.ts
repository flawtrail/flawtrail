import type { APIRequestContext } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { agentWith, use } from "./agent-helpers";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// A report theme asks for the floor on every finding: from the designer, through
// the finding and its QA, to the report. People and agents fill it in.

test.afterAll(() => prisma.$disconnect());

const FLOOR = { key: "floor", label: "Floor", type: "text", options: [], required: true, help: "As on the sign by the lift" };
const WING = { key: "wing", label: "Wing", type: "select", options: ["North", "South"], required: false, help: "" };

let admin: APIRequestContext;
let theme = "";
let engagement = "";
const ok = async <T>(r: Awaited<ReturnType<APIRequestContext["get"]>>): Promise<T> => {
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
};
/** What the theme asks for from now on. */
async function ask(fields: object[]) {
  await ok(await admin.patch(`/api/themes/${theme}`, { data: { draft: { ...(await ok<{ draft: object }>(await admin.get(`/api/themes/${theme}`))).draft, findingFields: fields } } }));
  await ok(await admin.post(`/api/themes/${theme}/publish`, { data: { note: "" } }));
}
const finding = async (title: string) => (await ok<{ id: string }>(await admin.post(`/api/engagements/${engagement}/findings`, { data: { title } }))).id;

test.beforeEach(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  theme = (await ok<{ id: string }>(await admin.post("/api/themes", { data: { name: `On site (e2e ${Date.now()})`, preset: "nordic" } }))).id;
  engagement = (await ok<{ id: string }>(await admin.post("/api/engagements", { data: { title: `Head office (e2e ${Date.now()})`, type: "web_app", themeId: theme } }))).id;
  await ok(await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "active" } }));
});
test.afterEach(async () => {
  await prisma.engagement.deleteMany({ where: { id: engagement } });
  await prisma.themeVersion.deleteMany({ where: { themeId: theme } });
  await prisma.theme.deleteMany({ where: { id: theme } });
  await admin.dispose();
});

test("the designer adds a field, and the pages beside it show it", async ({ page, isMobile }) => {
  test.skip(isMobile, "The preview needs a wider screen");
  await page.goto(`/settings/themes/${theme}`);
  await page.getByRole("navigation", { name: "Theme sections" }).getByRole("button", { name: "Fields on findings" }).click();
  await page.getByRole("button", { name: "Add field" }).click();
  // The organisation's own can be asked for too.
  await expect(page.getByRole("menuitem", { name: "Exploited during the test" })).toBeVisible();
  await page.getByRole("menuitem", { name: "New field" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Label").fill("Floor");
  await expect(dialog.getByLabel("Key")).toHaveValue("floor");
  await dialog.getByText("Required", { exact: true }).click();
  await dialog.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByRole("button", { name: "Change Floor" })).toContainText("Text, required");
  await expect(page.locator(".sk-preview-pages .sk-page:visible .sk-c-finding-meta").first()).toContainText("Floor");

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(/Version \d+ published/).first()).toBeVisible();
  const { themes } = await ok<{ themes: { id: string; asks: string[] }[] }>(await admin.get("/api/workspace"));
  expect(themes.find((t) => t.id === theme)!.asks).toEqual(["Floor"]);

  await page.getByRole("button", { name: "Change Floor" }).click();
  await expect(dialog.getByLabel("Key")).toBeDisabled();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: "Change Floor" })).toHaveCount(0);
});

test("a finding can't go to QA without it, and the report prints it", async ({ page, isMobile }) => {
  await ask([FLOOR, WING]);
  const id = await finding("Door to the server room was propped open");
  await page.goto(`/engagements/${engagement}/settings`);
  await expect(page.getByText("Also asks for Floor and Wing on every finding.")).toBeVisible();

  await page.goto(`/engagements/${engagement}/findings/${id}`);
  await expect(page.getByText(/Asked for by the report theme On site/)).toBeVisible();
  await expect(page.getByText("Needed before QA.")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Send to QA" }).first().click();
  await expect(page.getByText("Fill in Floor first.").first()).toBeVisible();
  const floor = page.getByRole("textbox", { name: "Floor" });
  await expect(floor).toBeFocused();
  await expect(floor).toBeInViewport();
  await expect(page.getByRole("banner"), "only the finding scrolled").toBeInViewport({ ratio: 1 });
  const refused = await admin.post(`/api/findings/${id}/transition`, { data: { to: "in_review" } });
  expect([refused.status(), ((await refused.json()) as { statusMessage: string }).statusMessage]).toEqual([409, "Fill in Floor before submitting it for review."]);
  // Sent on while it is still being saved.
  await floor.fill("3rd, by the lift");
  await page.getByRole("button", { name: "Send to QA" }).first().click();
  await expect(page.getByText("In review").or(page.getByText("In QA")).first()).toBeVisible();
  await ok(await admin.post(`/api/findings/${id}/transition`, { data: { to: "ready" } }));

  const { data } = await ok<{ data: { findings: { fields: object[] }[] } }>(await admin.get(`/api/engagements/${engagement}/report`));
  expect(data.findings[0]!.fields).toEqual([{ key: "floor", label: "Floor", type: "text", value: "3rd, by the lift", text: "3rd, by the lift" }]);
  if (!isMobile) {
    await page.goto(`/engagements/${engagement}/report`);
    await expect(page.locator(".sk-c-finding-meta").first()).toContainText("3rd, by the lift");
  }

  // Asked for after QA: nothing stops, but whoever delivers is told.
  await ask([FLOOR, { ...WING, required: true }]);
  await ok(await admin.post(`/api/engagements/${engagement}/status`, { data: { status: "reporting" } }));
  await page.goto(`/engagements/${engagement}/report?deliver=1`);
  await expect(page.getByRole("dialog")).toContainText("Not filled in: Wing, on F-01.");
  await expect(page.getByRole("dialog").getByRole("link", { name: "F-01" })).toHaveAttribute("href", `/engagements/${engagement}/findings/${id}`);
});

test("an agent is told what to fill in", async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, "Nothing on a screen");
  await ask([FLOOR, WING]);
  const agent = await agentWith(playwright, baseURL!, admin, "write");
  try {
    await prisma.engagementMember.create({ data: { engagementId: engagement, userId: agent.id, role: "tester" } });
    const brief = await use(agent.api, "get_engagement", { engagementId: engagement });
    expect(brief.value!.findingFields).toEqual(expect.arrayContaining([
      { key: "floor", label: "Floor", type: "text", required: true, help: FLOOR.help },
      { key: "wing", label: "Wing", type: "select", options: ["North", "South"], required: false, help: "" },
    ]));
    const submit = (fields?: object) => use(agent.api, "submit_finding", { engagementId: engagement, title: "Badge reader accepts a copied card", severity: "high", fields });
    expect((await submit({ level: "3" })).error).toMatch(/level isn't a field of findings here\. Use .*floor, wing/);
    expect((await submit({ wing: "West" })).error).toContain("Wing must be one of North, South");
    expect((await submit({ wing: "North" })).text).toContain("Still to be filled in by them: Floor");
    const { findingId } = (await submit({ floor: "3", wing: "North" })).value as { findingId: string };
    expect((await ok<{ fields: object }>(await admin.get(`/api/findings/${findingId}`))).fields).toEqual({ floor: "3", wing: "North" });
  } finally {
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
  }
});
