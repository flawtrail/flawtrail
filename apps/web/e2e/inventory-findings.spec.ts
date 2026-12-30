import type { APIRequestContext } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { sourceFor, takeIn } from "@flawtrail/db/inventory";
import { PEOPLE, seedAdmin } from "./env";
import { expect, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";
import { paint } from "./picture-helpers";

// Findings and the assets they affect: linked and taken off again from both sides, sent to the inventory only when that is
// on, and not a trace of them for somebody who may not see the finding.

test.afterAll(() => closeDb());

const PORTAL = "10.42.16.24";
const DATABASE = "10.42.16.31";

async function start(admin: APIRequestContext) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 90 + 10)}`;
  const send = async (method: "post" | "patch", path: string, data: unknown) => {
    const r = await admin[method](path, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return (await r.json()) as { id: string };
  };
  const post = (path: string, data: unknown) => send("post", path, data);
  const customer = (await post("/api/customers", { name: `Aster ${stamp}`, key: `F${stamp.slice(-6)}` })).id;
  const { results } = await takeIn(db, {
    source: await sourceFor(db, "import", "import:nmap", "Nmap", { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" }),
    customerId: customer,
    assets: [
      { type: "ip", value: PORTAL, hostname: "portal-01", services: [{ port: 443, name: "https", product: "nginx", version: "1.24" }, { port: 8443, name: "https" }] },
      { type: "ip", value: DATABASE, services: [{ port: 5432, name: "postgresql" }] },
    ],
    observedAt: new Date(Date.now() - 86_400_000),
  });
  const engagement = (await post("/api/engagements", { title: `Portal ${stamp}`, customerId: customer, type: "web_app" })).id;
  const title = `Reset link can be used twice ${stamp}`;
  const finding = (await post(`/api/engagements/${engagement}/findings`, { title, affected: [`${PORTAL}:9443`, "10.42.16.77"] })).id;
  return { customer, portal: results[0]!.assetId!, database: results[1]!.assetId!, engagement, finding, title, stamp, post, send };
}
const json = async <T>(api: APIRequestContext, path: string): Promise<T> => {
  const r = await api.get(path);
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
};

test("a finding is linked to two assets and two services, and only seen by those who may", async ({ page, playwright, baseURL }) => {
  const [admin, owner] = await Promise.all([apiAs(playwright, baseURL!, "admin"), apiAs(playwright, baseURL!, "owner")]);
  const { portal, database, engagement, finding, title, stamp, post } = await start(admin);
  const upload = await admin.post("/api/assets", { multipart: { kind: "evidence", file: { name: "reset.png", mimeType: "image/png", buffer: await paint(page, 300, 200) } } });
  expect(upload.ok(), await upload.text()).toBe(true);
  const { id: file } = (await upload.json()) as { id: string };
  await post(`/api/findings/${finding}/evidence`, { kind: "image", assetId: file, caption: "Reset twice" });

  await page.goto(`/findings/${finding}`);
  const section = page.getByRole("region", { name: "Affected assets" });
  const link = async (address: string) => {
    await section.getByRole("button", { name: "Link asset" }).click();
    await page.getByPlaceholder("Address, name or hostname").fill(address);
    await page.getByRole("option", { name: address }).click();
  };
  const narrow = async (now: RegExp, to: RegExp) => {
    await section.getByRole("combobox", { name: `Which part of ${PORTAL}` }).filter({ hasText: now }).first().click();
    await page.getByRole("option", { name: to }).click();
    await expect(section.getByRole("combobox").filter({ hasText: to })).toBeVisible();
  };
  await link(PORTAL);
  await narrow(/whole/i, /^443\/tcp/);
  await link(PORTAL);
  await narrow(/whole/i, /^8443\/tcp/);
  await link(DATABASE);
  await expect(section.getByRole("listitem")).toHaveCount(3);

  // The other way round it is one finding, with both of the services it is about.
  await page.goto(`/inventory/${portal}?tab=findings`);
  await expect(page.getByRole("tab", { name: /Findings/ }).or(page.getByRole("link", { name: /Findings\s*1/ })).first()).toContainText("1");
  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row).toHaveCount(1);
  const on = (port: string) => row.getByText(port, { exact: true });
  await expect(on("443/tcp")).toBeVisible();
  await expect(on("8443/tcp")).toBeVisible();
  await row.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: /8443\/tcp/ }).click();
  await expect(page.getByText("Finding removed from this asset").first()).toBeVisible();
  await expect(on("8443/tcp")).toHaveCount(0);
  await expect(on("443/tcp")).toBeVisible();
  const { items } = await json<{ items: { asset: { key: string }; service: { port: number } | null }[] }>(admin, `/api/findings/${finding}/assets`);
  expect(items.map((l) => `${l.asset.key} ${l.service?.port ?? ""}`).sort()).toEqual([`${PORTAL} 443`, `${DATABASE} `].sort());

  // It is said once in the activity of the finding, both ways.
  const said = await db.ActivityEvent.where((a) => a.entityId.eq(finding)).select("action").all();
  expect(said.filter((a) => a.action === "linked_asset").length).toBeGreaterThanOrEqual(3);
  expect(said.filter((a) => a.action === "unlinked_asset")).toHaveLength(1);

  // Somebody who reads the whole inventory, and no engagement. The owner doesn't see the inventory at all.
  const role = (await post("/api/roles", { name: `Reads assets ${stamp}`, permissions: ["inventory.view_all"] })).id;
  const { password } = seedAdmin();
  const email = `reader-${stamp}@findings.example`;
  await post("/api/users", { email, name: "Reader", roleId: role, password });
  const reader = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
  expect((await reader.post("/api/auth/login", { data: { email, password } })).ok()).toBe(true);
  expect((await admin.get(`/api/assets/${file}`)).ok()).toBe(true);
  expect((await reader.get(`/api/assets/${file}`)).ok()).toBe(false);
  for (const asset of [portal, database]) {
    const seen = await (await reader.get(`/api/inventory/assets/${asset}`)).text();
    expect(seen).toContain(asset === portal ? PORTAL : DATABASE);
    for (const trace of [title, finding, engagement, file]) expect(seen).not.toContain(trace);
    expect(seen).toMatch(/"findings":\s*\[\s*\]/);
    expect(await json(reader, `/api/inventory/assets/${asset}/findings?q=Reset`)).toEqual({ items: [] });
  }
  for (const path of ["", "/assets", "/assets/search?q=10", "/inventory"]) expect((await reader.get(`/api/findings/${finding}${path}`)).ok(), path).toBe(false);
  expect((await reader.post(`/api/findings/${finding}/assets`, { data: { assetId: database } })).ok()).toBe(false);
  for (const path of [`/api/search?q=${stamp}`, `/api/inventory/assets?q=${stamp}`, "/api/activity"]) expect(await (await reader.get(path)).text(), path).not.toContain(finding);
  expect((await owner.get(`/api/inventory/assets/${portal}`)).status()).toBeGreaterThanOrEqual(403);
  expect((await owner.get(`/api/findings/${finding}/assets`)).ok()).toBe(false);
});

test("a finding tells the inventory nothing until that is on, and then only what somebody chose", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The same window; its layout on a phone is tested with the other dialogs.");
  const [admin, tester] = await Promise.all([apiAs(playwright, baseURL!, "admin"), apiAs(playwright, baseURL!, "tester")]);
  const { customer, portal, engagement, finding, post, send } = await start(admin);
  const all = async () => {
    const a = (await db.InventoryAsset.first({ id: portal }))!;
    return { revision: a.revision, facts: (await db.InventoryFact.where({ assetId: portal }).select("id").all()).length, waiting: (await db.InventoryProposal.where({ customerId: customer }).select("id").all()).length };
  };
  // Off for this customer, whatever holds for the others.
  const rules = (mode: string) => send("patch", "/api/inventory/settings", { customer, set: { findings: { mode, customers: [], fields: ["software", "tags"], types: ["ip", "host", "domain", "application"], states: ["ready", "released"], creates: true } } });
  await rules("off");
  const before = await all();
  const https = (await db.InventoryService.where({ assetId: portal, port: 443 }).select("id").first())!.id;
  await post(`/api/findings/${finding}/assets`, { assetId: portal, serviceId: https });
  await send("patch", `/api/findings/${finding}`, { tags: ["Internet facing"] });
  for (const to of ["in_review", "ready"]) await post(`/api/findings/${finding}/transition`, { to });
  expect((await admin.get(`/api/findings/${finding}/inventory`)).status()).toBe(409);
  expect(await all()).toEqual(before);
  await page.goto(`/findings/${finding}`);
  const section = page.getByRole("region", { name: "Affected assets" });
  await expect(section.getByRole("listitem")).toHaveCount(1);
  await expect(section.getByRole("button", { name: "Update inventory" })).toHaveCount(0);

  await rules("review");
  // A tester of the team may suggest, and somebody else decides.
  await db.EngagementMember.create({ engagementId: engagement, userId: (await db.User.where({ email: PEOPLE.tester }).select("id").first())!.id, role: "tester" });
  const offer = await json<{ atOnce: boolean; assets: { values: { field: string }[]; ports: { port: number }[] }[]; fresh: { value: string }[] }>(tester, `/api/findings/${finding}/inventory`);
  expect(offer).toMatchObject({ atOnce: false, assets: [{ values: [{ field: "tags" }], ports: [{ port: 9443 }] }], fresh: [{ value: "10.42.16.77" }] });
  const sent = await tester.post(`/api/findings/${finding}/inventory`, { data: { assets: [{ id: portal, services: [{ port: 443, transport: "tcp", product: "nginx", version: "1.26" }] }] } });
  expect(await sent.json()).toMatchObject({ changed: 0, waiting: 1 });
  expect((await tester.post(`/api/findings/${finding}/inventory`, { data: { assets: [{ id: portal, hostname: "elsewhere.example" }] } })).status()).toBe(400);
  expect((await all()).revision).toBe(before.revision);

  // An administrator decides about the inventory anyway, so what they send counts at once.
  await page.reload();
  await section.getByRole("button", { name: "Update inventory" }).click();
  const dialog = page.getByRole("dialog", { name: "Update the inventory" });
  await expect(dialog.getByRole("checkbox", { name: "9443/tcp is open" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Add tags: Internet facing" })).not.toBeChecked();
  await dialog.getByText("Add tags: Internet facing").click();
  await dialog.getByText("10.42.16.77").click();
  await dialog.getByRole("group", { name: /443\/tcp/ }).first().getByRole("textbox", { name: "Version" }).fill("1.26");
  await dialog.getByRole("button", { name: "Update inventory" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(section.getByRole("listitem")).toHaveCount(2);
  const services = await db.InventoryService.where({ assetId: portal }).orderBy((s) => s.port.asc()).select("port", "version").all();
  expect(services).toEqual([{ port: 443, version: "1.26" }, { port: 8443, version: "" }, { port: 9443, version: "" }]);
  expect((await db.InventoryAsset.first({ id: portal }))!.tags).toContain("Internet facing");
});
