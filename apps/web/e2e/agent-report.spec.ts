import type { APIRequestContext } from "@playwright/test";
import { agentWith, use, type Agent } from "./agent-helpers";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// An agent writes in the report while somebody has it open: the text arrives, nothing they
// write is lost, and nobody delivers it without hearing what the agent changed.

interface Section {
  sectionId: string;
  title: string;
  text: string;
  revision: string;
}
const sectionsOf = async (agent: Agent, engagementId: string) => (await use(agent.api, "get_report", { engagementId })).value!.sections as Section[];
async function write(agent: Agent, engagementId: string, title: string, text: string) {
  const { sectionId, revision } = (await sectionsOf(agent, engagementId)).find((s) => s.title === title)!;
  const r = await use(agent.api, "write_report_section", { sectionId, revision, text });
  expect(r.error).toBeUndefined();
  return r.value as unknown as Section;
}
async function engagement(admin: APIRequestContext, title: string): Promise<string> {
  const r = await admin.post("/api/engagements", { data: { title, type: "web_app" } });
  expect(r.status(), await r.text()).toBeLessThan(300);
  const { id } = (await r.json()) as { id: string };
  for (const status of ["active", "reporting"]) expect((await admin.post(`/api/engagements/${id}/status`, { data: { status } })).status()).toBe(200);
  return id;
}

test("an agent writes a section that somebody has open, and they read it before they deliver", async ({ page, playwright, baseURL }) => {
  test.setTimeout(90_000);
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await engagement(admin, `Written by an agent (e2e ${Date.now()})`);
  const agent = await agentWith(playwright, baseURL!, admin, "report", [id]);
  const section = (title: string) => page.getByRole("region", { name: title, exact: true });
  const text = (title: string) => section(title).locator(".ProseMirror");
  try {
    await page.goto(`/engagements/${id}/report`);
    await hydrated(page);
    await expect(text("Executive summary")).toContainText("Summarise the overall");
    // Somebody writes in one section, and has the cursor there, while the agent writes in another.
    await text("Scope and approach").locator("p").first().click();
    await page.keyboard.press("Home");
    await page.keyboard.type("Tested ");
    await write(agent, id, "Executive summary", "The shop is **safe to open**.\n\n1. Fix the refunds first\n2. Then the rest\n\n{{keep 1}}");
    await page.keyboard.type("in December. ");
    await expect(text("Executive summary").locator("ol li")).toHaveCount(2);
    await expect(text("Executive summary")).not.toContainText("Summarise the overall");
    await expect(text("Executive summary").locator("[data-component], .sk-cb, .react-renderer, [data-node-view-wrapper]").first()).toBeAttached();
    await expect(text("Scope and approach")).toContainText("Tested in December. ");
    await expect(section("Executive summary").getByText(/^Changed by Recon agent/)).toBeVisible();
    await expect(section("Scope and approach").getByText(/^Changed by/)).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    // What the person just wrote is known to the agent, and it can't write over it unread.
    await expect.poll(async () => (await sectionsOf(agent, id)).find((s) => s.title === "Scope and approach")!.text).toContain("Tested in December.");

    await section("Executive summary").getByRole("button", { name: "View changes" }).click();
    const versions = page.getByRole("dialog", { name: "Version history" });
    await expect(versions.getByText("Fix the refunds first")).toBeVisible();
    await expect(versions.getByText("Summarise the overall")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await versions.getByRole("button", { name: "Restore this version" }).click();
    await expect(text("Executive summary")).toContainText("Summarise the overall");
    await expect(section("Executive summary").getByText(/^Changed by/)).toHaveCount(0);

    // It writes again, and adds a section. Then somebody delivers.
    await write(agent, id, "Executive summary", "The shop is safe to open.\n\n{{keep 1}}");
    expect((await use(agent.api, "add_report_section", { engagementId: id, title: "What went well", text: "They answered fast.", after: (await sectionsOf(agent, id))[0]!.sectionId })).error).toBeUndefined();
    await expect(text("What went well")).toHaveText("They answered fast.");
    await expect(section("What went well").getByText(/^Added by Recon agent/)).toBeVisible();
    await section("What went well").getByRole("button", { name: "Mark as read" }).click();
    await expect(section("What went well").getByText(/^Added by/)).toHaveCount(0);

    await page.goto(`/engagements/${id}/report?deliver=1`);
    await hydrated(page);
    const dialog = page.getByRole("dialog", { name: "Deliver the report" });
    await expect(dialog.getByText("Agents changed 1 section that nobody has marked as read.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Executive summary" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    // The agent goes on while the dialog is open.
    await write(agent, id, "What went well", "They answered within minutes.");
    await dialog.getByRole("button", { name: /^Deliver version/ }).click();
    await expect(dialog.getByText("An agent changed the report after you opened this.")).toBeVisible();
    await expect(dialog.getByText("Agents changed 2 sections that nobody has marked as read.")).toBeVisible();
    await dialog.getByRole("button", { name: "What went well" }).click();
    await expect(versions.getByText("within minutes")).toBeVisible();
    await versions.getByRole("button", { name: "Mark as read" }).click();
    await expect(section("What went well").getByText(/^Changed by/)).toHaveCount(0);

    await page.goto(`/engagements/${id}/report?deliver=1`);
    await hydrated(page);
    await expect(dialog.getByText("Agents changed 1 section that nobody has marked as read.")).toBeVisible();
    await dialog.getByRole("button", { name: /^Deliver version/ }).click();
    const message = page.locator(".sk-toast", { hasText: "Delivered version 1" });
    await expect(message).toBeVisible();
    // On a phone the versions open from below, and the message stands above them.
    if (isMobile(page)) {
      const panel = page.getByRole("dialog", { name: "Report panel" });
      await expect(panel).toBeVisible();
      await expect.poll(async () => {
        const [above, below] = [await message.boundingBox(), await panel.boundingBox()];
        return !!above && !!below && above.y >= 0 && above.y + above.height <= below.y;
      }).toBe(true);
    }
    await expect(section("Executive summary").getByText(/^Changed by/)).toHaveCount(0);

    // Now it is for people again.
    const { value } = await use(agent.api, "get_report", { engagementId: id });
    expect(value).toMatchObject({ canWrite: false });
    expect(value).not.toHaveProperty("audit");
    expect((await (await admin.get(`/api/activity?engagement=${id}&action=fetched_report`)).json()).rows).toHaveLength(1);
    const [first] = value!.sections as Section[];
    expect((await use(agent.api, "write_report_section", { sectionId: first!.sectionId, revision: first!.revision, text: "Late" })).error).toContain("can't be changed");
  } finally {
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await admin.post(`/api/engagements/${id}/status`, { data: { status: "closed" } });
    await agent.api.dispose();
    await admin.dispose();
  }
});

test("a key without the permission neither reads nor writes the report", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "no page in it");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await engagement(admin, `No permission (e2e ${Date.now()})`);
  const [may, mayNot] = [await agentWith(playwright, baseURL!, admin, "report", [id]), await agentWith(playwright, baseURL!, admin, "write", [id])];
  try {
    const { sectionId, revision } = (await sectionsOf(may, id))[0]!;
    expect((await use(mayNot.api, "get_report", { engagementId: id })).error).toBeTruthy();
    expect((await mayNot.api.get(`/api/v1/engagements/${id}/report`)).status()).toBe(403);
    expect((await mayNot.api.patch(`/api/v1/sections/${sectionId}`, { data: { revision, text: "x" } })).status()).toBe(403);
    expect((await mayNot.api.post(`/api/v1/engagements/${id}/sections`, { data: { title: "x", text: "x" } })).status()).toBe(403);
    // The pages' own routes take no key at all.
    for (const path of [`/api/engagements/${id}/report`, `/api/sections/${sectionId}/versions`]) expect((await may.api.get(path)).status()).toBe(401);
    expect((await may.api.patch(`/api/v1/sections/${sectionId}`, { data: { revision: "old", text: "x" } })).status()).toBe(409);
    expect((await may.api.patch(`/api/v1/sections/${sectionId}`, { data: { revision, text: "Over REST" } })).status()).toBe(200);
  } finally {
    for (const a of [may, mayNot]) {
      await admin.delete(`/api/agents/tokens/${a.tokenId}`);
      await a.api.dispose();
    }
    await admin.dispose();
  }
});
