import type { APIRequestContext } from "@playwright/test";
import { agentWith, use, type Agent } from "./agent-helpers";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// An agent corrects what it submitted while somebody has it open. Nobody accepts, dismisses
// or merges a text they haven't read, and what changed is there to see.

interface Read {
  revision: string;
  canUpdate: string[];
  description: string;
}
const read = async (agent: Agent, id: string) => (await (await agent.api.get(`/api/v1/findings/${id}`)).json()) as Read;
async function change(agent: Agent, id: string, data: object) {
  const r = await agent.api.patch(`/api/v1/findings/${id}`, { data: { revision: (await read(agent, id)).revision, ...data } });
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as { changed: string[]; left: string[] };
}
async function submit(agent: Agent, engagement: string, title: string): Promise<string> {
  const r = await agent.api.post(`/api/v1/engagements/${engagement}/findings`, { data: { title, severity: "low", description: "The meter answers without a password.", affected: ["https://meter-api.nordlys.example/raw"] } });
  expect(r.status(), await r.text()).toBeLessThan(300);
  return ((await r.json()) as { findingId: string }).findingId;
}
const stateOf = async (admin: APIRequestContext, id: string) => ((await (await admin.get(`/api/findings/${id}`)).json()) as { state: string }).state;

test("somebody who sorts triage reads what an agent changed before they accept it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagement = (await engagementIds(admin))["PT-26-016"]!;
  const agent = await agentWith(playwright, baseURL!, admin, "write");
  const at = Date.now();
  const ids: string[] = [];
  try {
    for (const n of ["One", "Two", "Three"]) ids.push(await submit(agent, engagement, `${n}: raw meter values (e2e ${at})`));
    const [one, two, three] = ids as [string, string, string];
    await page.goto(`/engagements/${engagement}/triage`);
    await hydrated(page);
    const row = (id: string) => page.locator(`[data-queue="${id}"]`);
    const preview = isMobile(page) ? page.getByRole("dialog") : page.getByRole("region", { name: "Selected finding" });
    await row(one).click();
    await expect(preview.getByText("The meter answers without a password.")).toBeVisible();

    const said = await change(agent, one, { title: `One: raw meter values without a login (e2e ${at})`, description: "The meter answers **everybody**:\n\n1. Open `__data.json`\n2. Read the values" });
    expect(said).toMatchObject({ changed: ["title", "description"], left: [] });
    expect(await read(agent, one)).toMatchObject({ description: "The meter answers **everybody**:\n\n1. Open `__data.json`\n2. Read the values" });

    await preview.getByRole("button", { name: /^Accept/ }).click();
    await expect(page.getByText("An agent changed this after you opened it")).toBeVisible();
    const versions = page.getByRole("dialog", { name: "Version history" });
    await expect(versions.getByText("Open __data.json")).toBeVisible();
    await expect(versions.getByText("without a login")).toBeVisible();
    expect(await stateOf(admin, one)).toBe("triage");
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press("Escape");
    await expect(versions).toHaveCount(0);
    if (isMobile(page) && !(await preview.count())) await row(one).click();
    await expect(preview.getByText(/^Changed by Recon agent/)).toBeVisible();
    await expect(preview.locator("ol li").first()).toHaveText("Open __data.json");
    await expectNoHorizontalOverflow(page);
    await preview.getByRole("button", { name: /^Accept/ }).click();
    await expect(page.getByText(/^Accepted as F-\d+/)).toBeVisible();
    expect(await stateOf(admin, one)).toBe("draft");

    // Two at once: the one that changed stays behind.
    for (const id of [two, three]) await row(id).locator("label").click();
    await change(agent, three, { severity: "high" });
    await page.getByRole("button", { name: "Accept 2" }).click();
    await expect(page.getByText("An agent changed this after you opened it").last()).toBeVisible();
    await expect(row(two)).toHaveCount(0);
    await expect(row(three)).toContainText("Changed by Recon agent");
    expect([await stateOf(admin, two), await stateOf(admin, three)]).toEqual(["draft", "triage"]);
    // Nor through the API, by somebody who says nothing about what they read.
    const blind = await admin.post(`/api/findings/${three}/transition`, { data: { to: "dismissed" } });
    expect([blind.status(), ((await blind.json()) as { data: unknown }).data]).toMatchObject([409, { code: "changed", since: 1 }]);
    expect((await admin.post(`/api/findings/${three}/merge`, { data: { into: two } })).status()).toBe(409);
  } finally {
    for (const id of ids) await admin.delete(`/api/findings/${id}`);
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
    await admin.dispose();
  }
});

test("what an agent changes arrives on a page that is open, and the earlier text can be put back", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "the same page and the same sheet as above");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagement = (await engagementIds(admin))["PT-26-016"]!;
  const agent = await agentWith(playwright, baseURL!, admin, "write");
  const id = await submit(agent, engagement, `Open while it changes (e2e ${Date.now()})`);
  try {
    await page.goto(`/engagements/${engagement}/findings/${id}`);
    await hydrated(page);
    const editor = page.locator(".sk-fnarr .ProseMirror").first();
    await expect(editor).toContainText("without a password");
    // Somebody writes in another field at the same time.
    const impact = page.locator(".sk-fnarr .ProseMirror").nth(1);
    await impact.click();
    await page.keyboard.type("Anybody reads ");
    await change(agent, id, { description: "The meter answers everybody." });
    await page.keyboard.type("the values.");
    await expect(editor).toHaveText("The meter answers everybody.");
    await expect(impact).toHaveText("Anybody reads the values.");
    await expect(page.getByText(/^Changed by Recon agent/)).toBeVisible();

    // The agent didn't write the impact, so it is told that it stays.
    await expect.poll(async () => (await read(agent, id) as unknown as { impact: string }).impact).toBe("Anybody reads the values.");

    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText("An agent changed this after you opened it")).toBeVisible();
    expect(await stateOf(admin, id)).toBe("triage");
    const versions = page.getByRole("dialog", { name: "Version history" });
    await expect(versions.getByText("compared with the current text")).toHaveText("Version 2 compared with the current text"); // The first is from before the person wrote.
    await versions.getByRole("button", { name: "Restore this version" }).click();
    await expect(editor).toHaveText("The meter answers without a password.");
    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await expect.poll(() => stateOf(admin, id)).toBe("draft");
    // Accepted: its own words are still its own, and what the person wrote isn't.
    expect(await change(agent, id, { recommendation: "Ask for a password.", impact: "Mine" })).toEqual(expect.objectContaining({ changed: ["recommendation"], left: ["impact"] }));
    expect((await use(agent.api, "update_finding", { findingId: id, revision: "old", title: "x" })).error).toContain("Somebody changed this finding since you read it");
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
    await admin.dispose();
  }
});

test("a report in the inbox that was corrected is read before it is sorted", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const agent = await agentWith(playwright, baseURL!, admin, "write");
  const title = `A console nobody knows (e2e ${Date.now()})`;
  const sent = await agent.api.post("/api/v1/inbox", { data: { title, severity: "low", description: "It answers on port 8080." } });
  expect(sent.status(), await sent.text()).toBe(201);
  const { reportId, revision } = (await sent.json()) as { reportId: string; revision: string };
  try {
    await page.goto("/inbox");
    await hydrated(page);
    const row = page.locator("[data-queue]").filter({ hasText: title });
    await row.click();
    const preview = isMobile(page) ? page.getByRole("dialog").filter({ hasText: "It answers" }) : page.getByRole("region", { name: "Selected report" });
    await expect(preview.getByText("It answers on port 8080.")).toBeVisible();
    const fixed = await agent.api.patch(`/api/v1/inbox/${reportId}`, { data: { revision, severity: "high", description: "It answers on port 8443." } });
    expect(fixed.status(), await fixed.text()).toBe(200);

    await preview.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("dialog", { name: "Dismiss this report" }).getByRole("button", { name: "Dismiss" }).click();
    const changes = page.getByRole("dialog", { name: "What changed" });
    await expect(changes.getByText("8443")).toBeVisible();
    await expect(changes.getByText("High")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press("Escape");
    await expect(changes).toHaveCount(0);
    await expect(row).toContainText("Changed");
    if (isMobile(page) && !(await preview.count())) await row.click();
    await preview.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("dialog", { name: "Dismiss this report" }).getByRole("button", { name: "Dismiss" }).click();
    await expect(row).toHaveCount(0);
    expect((await agent.api.patch(`/api/v1/inbox/${reportId}`, { data: { revision: "1", title: "Late" } })).status()).toBe(409);
  } finally {
    await admin.post(`/api/inbox/${reportId}/dismiss`, { data: { reason: "e2e", revision: 1 } });
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
    await admin.dispose();
  }
});
