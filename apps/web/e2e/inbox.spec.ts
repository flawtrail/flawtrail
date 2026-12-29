import type { APIRequestContext } from "@playwright/test";
import { reconAgent, tokenFor } from "./agent-helpers";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// The shared inbox: people and agents report what they can't place, and
// somebody who sorts it gives it an engagement and a system. From then on it
// is a finding like any other.

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
type Report = { id: string; title: string; state: string; reason: string; finding: { id: string; ref: string | null } | null; suggestion: { system: { key: string } | null; engagement: { code: string } | null; because: string } | null; evidence: { assetId: string | null }[]; access: { canSort: boolean; canWithdraw: boolean; canRestore: boolean } };
type List = { items: { id: string; title: string }[]; counts: Record<string, number>; canSort: boolean };

const report = async (as: APIRequestContext, id: string) => (await (await as.get(`/api/inbox/${id}`)).json()) as Report;
async function send(as: APIRequestContext, data: Record<string, unknown>): Promise<string> {
  const r = await as.post("/api/inbox", { data });
  expect(r.status(), await r.text()).toBe(201);
  return ((await r.json()) as { id: string }).id;
}
/** Out of the way again. Reports are kept for good, so what still waits is dismissed. */
async function clear(admin: APIRequestContext, titles: string[], findings: string[]) {
  for (const id of findings) if (id) await admin.delete(`/api/findings/${id}`);
  const { items } = (await (await admin.get("/api/inbox")).json()) as List;
  for (const i of items) if (titles.includes(i.title)) await admin.post(`/api/inbox/${i.id}/dismiss`, { data: { reason: "e2e" } });
}

test("a tester reports a finding without an engagement, and it shows up in Findings once accepted", async ({ page, browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const title = `Backup files readable on the meter host (e2e ${Date.now()})`;
  let findingId = "";
  const tester = await browser.newContext({ storageState: storageFor("tester"), baseURL });
  try {
    // As the tester: from the Findings page, without choosing anything but a title.
    const own = await tester.newPage();
    await own.goto("/findings");
    await hydrated(own);
    await own.getByRole("button", { name: "New finding" }).click();
    const dialog = own.getByRole("dialog");
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByLabel("What did you find?").fill("The folder **/backup** lists database dumps.\n\n- Friday\n- Saturday");
    await dialog.getByLabel("Affected targets, one per line").fill("https://files.meter-api.nordlys.example/backup/\n");
    await expectNoHorizontalOverflow(own);
    await dialog.getByRole("button", { name: "Send to the inbox" }).click();
    await expect(own.getByText("Sent to the inbox")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await own.goto("/inbox");
    await expect(own.getByRole("heading", { name: "My reports", level: 1 })).toBeVisible();
    await expect(own.locator("[data-queue]").filter({ hasText: title })).toBeVisible();
    await expect(own.locator("[data-queue]").filter({ hasText: "Message broker answers" }), "only their own").toHaveCount(0);

    // It isn't a finding yet.
    const search = async () => ((await (await admin.get("/api/findings", { params: { q: title } })).json()) as { items: { id: string; title: string; state: string }[] }).items.filter((f) => f.title === title);
    expect(await search()).toEqual([]);

    // As the administrator: it is suggested where it belongs, and accepted there.
    await page.goto("/inbox");
    await page.locator("[data-queue]").filter({ hasText: title }).click();
    const preview = isMobile(page) ? page.getByRole("dialog") : page.getByRole("region", { name: "Selected report" });
    await expect(preview.getByText("Probably")).toContainText("Smart meter backend");
    await expect(preview.getByText("lists database dumps")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await preview.getByRole("button", { name: "Accept…" }).click();
    const accept = page.getByRole("dialog", { name: "Accept this report" });
    await expect(accept.getByRole("combobox", { name: "Engagement" })).toContainText("PT-26-016");
    await expect(accept.getByRole("combobox", { name: "System" })).toContainText("METER");
    await expectNoHorizontalOverflow(page);
    await accept.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText(/^Accepted as PT-26-016-F\d+/)).toBeVisible();
    await expect(page.locator("[data-queue]").filter({ hasText: title })).toHaveCount(0);

    const [found] = await search();
    findingId = found!.id;
    const f = (await (await admin.get(`/api/findings/${findingId}`)).json()) as { state: string; number: number; createdBy: { name: string }; assignee: { name: string } | null; system: { key: string } };
    expect(f).toMatchObject({ state: "draft", createdBy: { name: "Jonas Berg" }, assignee: { name: "Jonas Berg" }, system: { key: "METER" } });
    await page.goto(`/findings?q=${encodeURIComponent(title)}`);
    await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
    await page.goto(`/findings/${findingId}`);
    await page.getByText("Activity", { exact: true }).click();
    await expect(page.getByText("accepted it from the inbox")).toBeVisible();

    // The tester follows it to the finding.
    await own.goto("/inbox?state=accepted");
    await hydrated(own);
    await own.locator("[data-queue]").filter({ hasText: title }).click();
    await expect(own.getByRole("link", { name: title }).first()).toHaveAttribute("href", `/findings/${findingId}`);
  } finally {
    await clear(admin, [title], [findingId]);
    await tester.close();
    await admin.dispose();
  }
});

test("a finding with an engagement opens as a draft at once", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(admin))["PT-26-016"]!;
  let findingId = "";
  try {
    await page.goto("/findings?new=1");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Title").fill("Straight into the engagement (e2e)");
    await dialog.getByRole("combobox", { name: "Engagement" }).click();
    await page.getByRole("option", { name: /PT-26-016/ }).click();
    await expect(dialog.getByLabel("Where could this belong? (optional)")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Create finding" }).click();
    await page.waitForURL(new RegExp(`/engagements/${id}/findings/c`));
    findingId = page.url().split("/").pop()!.split("?")[0]!;
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Straight into the engagement (e2e)");
  } finally {
    await clear(admin, [], [findingId]);
    await admin.dispose();
  }
});

test.describe("rules", () => {
  test.skip(({ isMobile }) => isMobile, "the same API on every screen");

  test("who sees and sorts what", async ({ playwright, baseURL }) => {
    const [admin, tester, consultant, owner] = await Promise.all((["admin", "tester", "consultant", "owner"] as const).map((w) => apiAs(playwright, baseURL!, w)));
    const title = `Rules (e2e ${Date.now()})`;
    let findingId = "";
    try {
      const upload = await tester!.post("/api/assets", { multipart: { file: { name: "proof.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") }, kind: "evidence" } });
      expect(upload.ok(), await upload.text()).toBe(true);
      const asset = (await upload.json()) as { id: string };
      const id = await send(tester!, { title, hint: "On the VPN gateway", affected: ["vpn.nordlys.example"], evidence: [{ kind: "image", assetId: asset.id }] });

      // Seen by its reporter and by whoever sorts, nobody else. The same goes for its picture.
      expect((await report(tester!, id)).access).toEqual({ canSort: false, canWithdraw: true, canRestore: false });
      expect((await report(admin!, id)).suggestion).toMatchObject({ system: { key: "VPN" }, engagement: { code: "PT-27-001" } });
      for (const as of [consultant!, owner!]) {
        expect((await as.get(`/api/inbox/${id}`)).status()).toBe(404);
        expect((await as.post(`/api/inbox/${id}/dismiss`, { data: {} })).status()).toBe(404);
        expect(((await (await as.get("/api/inbox")).json()) as List).items).toEqual([]);
        expect((await as.get(`/api/assets/${asset.id}`)).status()).toBeGreaterThanOrEqual(403);
      }
      expect((await tester!.get(`/api/assets/${asset.id}`)).status()).toBe(200);
      expect((await owner!.post("/api/inbox", { data: { title } })).status(), "owners don't report").toBe(403);
      // Naming somebody else's file in a report of one's own doesn't open it.
      expect((await consultant!.post("/api/inbox", { data: { title, evidence: [{ kind: "image", assetId: asset.id }] } })).status()).toBe(400);

      // Only people who sort accept, and only once.
      const engagements = await engagementIds(admin!);
      const data = { engagementId: engagements["PT-26-016"]!, systemId: null };
      expect((await tester!.post(`/api/inbox/${id}/accept`, { data })).status()).toBe(403);
      expect((await admin!.post(`/api/inbox/${id}/accept`, { data: { ...data, engagementId: engagements["PT-26-011"] } })).status(), "delivered").toBe(400);
      expect((await report(admin!, id)).state, "nothing is saved halfway").toBe("waiting");
      const both = await Promise.all([1, 2].map(() => admin!.post(`/api/inbox/${id}/accept`, { data })));
      expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
      findingId = ((await both.find((r) => r.ok())!.json()) as { id: string }).id;
      expect((await admin!.post(`/api/inbox/${id}/restore`)).status(), "it is a finding now").toBe(409);

      // A deleted finding gives the report back.
      await admin!.delete(`/api/findings/${findingId}`);
      expect((await report(admin!, id)).access.canRestore).toBe(true);
      expect((await admin!.post(`/api/inbox/${id}/restore`)).status()).toBe(200);
      findingId = "";

      // Reporters take back their own; what somebody else dismissed stays so.
      expect((await tester!.post(`/api/inbox/${id}/dismiss`, { data: {} })).status()).toBe(200);
      expect((await tester!.post(`/api/inbox/${id}/restore`)).status()).toBe(200);
      expect((await admin!.post(`/api/inbox/${id}/dismiss`, { data: { reason: "A test server" } })).status()).toBe(200);
      expect(await report(tester!, id)).toMatchObject({ state: "dismissed", reason: "A test server" });
      expect((await tester!.post(`/api/inbox/${id}/restore`)).status()).toBe(403);
    } finally {
      await clear(admin!, [title], [findingId]);
      for (const c of [admin, tester, consultant, owner]) await c!.dispose();
    }
  });

  test("a report is added to a finding that is already there", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const engagementId = (await engagementIds(admin))["PT-26-016"]!;
    const stamp = Date.now();
    const title = `The same thing on another host (e2e ${stamp})`;
    const created = (await (await admin.post(`/api/engagements/${engagementId}/findings`, { data: { title: `Target of a merge (e2e ${stamp})`, affected: ["a.example"] } })).json()) as { id: string };
    try {
      const id = await send(admin, { title, affected: ["b.example", "a.example"], evidence: [{ kind: "text", body: "proof" }] });
      await page.goto(`/inbox?item=${id}`);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await page.keyboard.press("a");
      const dialog = page.getByRole("dialog", { name: "Accept this report" });
      await dialog.getByRole("combobox", { name: "Engagement" }).click();
      await page.getByRole("option", { name: /PT-26-016/ }).click();
      await dialog.getByText("Add to existing finding").click();
      await dialog.getByPlaceholder("Search by title or ID").fill(`merge (e2e ${stamp})`);
      await dialog.getByText(`Target of a merge (e2e ${stamp})`).click();
      await dialog.getByRole("button", { name: "Add to finding" }).click();
      await expect(page.getByText(/^Added to /)).toBeVisible();
      const f = (await (await admin.get(`/api/findings/${created.id}`)).json()) as { affected: string[]; evidence: { body: string }[] };
      expect(f.affected).toEqual(["a.example", "b.example"]);
      expect(f.evidence.map((e) => e.body)).toEqual(["proof"]);
      expect((await report(admin, id)).finding?.id).toBe(created.id);
    } finally {
      await clear(admin, [title], [created.id]);
      await admin.dispose();
    }
  });

  test("an agent reports what it can't place, once", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const recon = await reconAgent(admin);
    const issued = (await (await admin.post(`/api/agents/${recon.id}/tokens`, { data: tokenFor("e2e", recon.on) })).json()) as { id: string; secret: string };
    const agent = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${issued.secret}` } });
    const title = `Open port nobody knows (e2e ${Date.now()})`;
    const body = { title, severity: "low", fingerprint: `e2e-${Date.now()}`, affected: ["198.51.100.7:9200"], description: "It answers.", hint: "Next to the mail server", system: "something unknown" };
    try {
      const first = await agent.post("/api/v1/inbox", { data: body });
      expect(first.status(), await first.text()).toBe(201);
      const { reportId } = (await first.json()) as { reportId: string };
      const again = await agent.post("/api/v1/inbox", { data: { ...body, affected: ["198.51.100.8:9200"] } });
      expect(again.status()).toBe(200);
      expect(await again.json()).toMatchObject({ reportId, merged: true, addedAffected: 1 });
      expect((await agent.get(`/api/inbox/${reportId}`)).status(), "not the app's own API").toBeGreaterThanOrEqual(401);

      await page.goto(`/inbox?item=${reportId}`);
      await expect(page.getByRole("region", { name: "Selected report" })).toContainText("Reported by Recon agent");
      await page.keyboard.press("d");
      const dialog = page.getByRole("dialog", { name: "Dismiss this report" });
      await dialog.getByRole("textbox").fill("Taken down last week");
      await dialog.getByRole("button", { name: "Dismiss" }).click();
      await expect(page.getByText("Report dismissed", { exact: true })).toBeVisible();
      const told = (await (await agent.post("/api/v1/inbox", { data: body })).json()) as { state: string; message: string };
      expect(told.state).toBe("dismissed");
      expect(told.message).toContain("Taken down last week");
    } finally {
      await clear(admin, [title], []);
      await admin.delete(`/api/agents/tokens/${issued.id}`);
      await agent.dispose();
      await admin.dispose();
    }
  });

  test("delivering warns about findings no owner will get", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const engagementId = (await engagementIds(admin))["PT-26-014"]!;
    const { items } = (await (await admin.get(`/api/engagements/${engagementId}/findings`)).json()) as { items: { id: string; state: string; system: { id: string } | null }[] };
    const f = items.find((i) => i.state === "ready" && i.system)!;
    try {
      expect((await admin.patch(`/api/findings/${f.id}`, { data: { systemId: null } })).status()).toBe(200);
      await page.goto(`/engagements/${engagementId}/report?deliver=1`);
      const warning = page.getByRole("dialog").getByText("1 finding has no system");
      await expect(warning).toContainText("no owner is asked to fix it");
      await page.getByRole("link", { name: "Choose a system first" }).click();
      await expect(page).toHaveURL(/system=none/);
      await expect(page.locator(`a[href$="/findings/${f.id}"]`).first()).toBeVisible();
    } finally {
      await admin.patch(`/api/findings/${f.id}`, { data: { systemId: f.system!.id } });
      await admin.dispose();
    }
  });

  test("a delivery says which findings no owner got, until they have a system", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const post = async (url: string, data: Record<string, unknown> = {}) => {
      const r = await admin.post(url, { data });
      expect(r.ok(), `${url} ${r.status()}`).toBe(true);
      return (await r.json()) as { id: string };
    };
    const { systems } = (await (await admin.get("/api/workspace")).json()) as { systems: { id: string; key: string }[] };
    const systemId = systems.find((s) => s.key === "PORTAL")!.id;
    const e = await post("/api/engagements", { title: `Without a system (e2e ${Date.now()})`, type: "web_app", systemIds: [systemId] });
    await post(`/api/engagements/${e.id}/status`, { status: "active" });
    const ids: string[] = [];
    for (const [title, system] of [["The invoice list is open", systemId], ["The backup host answers everybody", null]]) {
      const f = await post(`/api/engagements/${e.id}/findings`, { title, severity: "high", systemId: system, description: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] } });
      for (const to of ["in_review", "ready"]) await post(`/api/findings/${f.id}/transition`, { to });
      ids.push(f.id);
    }
    await page.goto(`/engagements/${e.id}/report?deliver=1`);
    await page.getByRole("dialog").getByRole("button", { name: /^Deliver version/ }).click();
    await expect(page.getByText("1 finding released to the system owners.")).toBeVisible();
    const said = page.getByText("1 finding has no system, so no system owner sees it.");
    await expect(said).toBeVisible();
    await page.getByRole("link", { name: "Show it" }).click();
    await expect(page).toHaveURL(/system=none/);
    await expect(page.locator(`a[href$="/findings/${ids[1]}"]`).first()).toBeVisible();
    await expect(page.locator(`a[href$="/findings/${ids[0]}"]`)).toHaveCount(0);

    expect((await admin.patch(`/api/findings/${ids[1]}`, { data: { systemId } })).ok()).toBe(true);
    const { findings } = (await (await admin.get(`/api/engagements/${e.id}`)).json()) as { findings: { unseen: number } };
    expect(findings.unseen).toBe(0);
    await admin.dispose();
  });
});
