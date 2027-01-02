import { randomBytes } from "node:crypto";
import { closeDb, contains, db, json, there } from "@flawtrail/db";
import { deleteInventoryOf, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

test.afterAll(() => closeDb());

test("asset observations share scoped history with MCP, including acknowledgements", async ({ page, playwright, baseURL }, info) => {
  seedAdmin();
  const mark = randomBytes(5).toString("hex");
  const name = `Observation reader ${mark}`;
  const admin = await apiAs(playwright, baseURL!, "admin");
  const shots = process.env.OBSERVATION_SHOTS;
  const mobile = info.project.name === "mobile";
  if (!mobile && shots) await page.setViewportSize({ width: 1500, height: 1030 });
  const shot = async (part: string) => {
    await expectNoHorizontalOverflow(page);
    if (shots) {
      await page.mouse.move(1, 1);
      await page.screenshot({ path: shots + "/observations-" + part + (mobile ? "-mobile" : "-desktop") + ".png", scale: "css", animations: "disabled" });
    }
  };
  const make = (n: string, key: string) => db.Customer.select("id","name").create({ name: shots ? n : n + " " + mark, key: key + mark.toUpperCase() });
  const aster = await make("Aster Financial", "A");
  const orbit = await make("Orbit Research AS", "B");
  const plugin = "netbox-" + mark;
  const src = await sourceFor(db, "plugin", "plugin:" + plugin, "NetBox");
  const scan = await sourceFor(db, "import", "import:nmap", "Nmap");
  const r = await admin.post("/api/agents", { data: { name, token: { name, rights: ["inventory_read"], all: false, engagementIds: [], inventoryOf: [aster.id], expiresInDays: 1 } } });
  expect(r.ok()).toBe(true);
  const { token } = await r.json();
  const agent = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${token.secret}` } });
  const day = (days: number) => new Date(Date.now() - days * 86400000);
  const setup = async (customerId: string) => {
    await takeIn(db, { source: scan, customerId, assets: [{ type: "ip", value: "10.40.0.10", hostname: "payment-api.aster.example",
      services: [{ port: 8443, transport: "tcp", state: "open", name: "https" }, { port: 443, transport: "tcp", state: "closed", name: "https" }] }] });
    const asset = there(await db.InventoryAsset.where({ customerId, key: "10.40.0.10" }).first());
    const link = await db.InventoryExternal.create({ assetId: asset.id, scope: customerId, sourceId: src.id, externalId: "addresses/4" });
    const discrepancy = async (port: number, kind: string, title: string, expected: string, observed: string, history: string[]) => {
      const signal = await db.InventorySignal.create({ externalId: link.id, key: "tcp/" + port, kind, title, expected, observed,
        status: "open", transport: "tcp", port, firstAt: day(9), lastAt: day(0), changedAt: day(port === 8443 ? 1 : 2), revision: history.length });
      for (const [i, action] of history.entries()) {
        await db.InventorySignalEvent.create({ signalId: signal.id, action, revision: i + 1, at: day([9, 5, 1][i]!),
          details: json({ kind, title, expected: action === "resolved" ? "tcp/8443" : expected, observed }) });
      }
      return signal.id;
    };
    const id = await discrepancy(8443, "undocumented_port", "Undocumented open port", "Not listed", "tcp/8443 open", ["detected", "resolved", "reopened"]);
    await discrepancy(443, "unavailable_service", "Declared service unavailable", "tcp/443", "tcp/443 closed", ["detected"]);
    return { id, asset: asset.id };
  };
  try {
    const one = await setup(aster.id), other = await setup(orbit.id);
    const list = (customer: string) => use(agent, "list_inventory_observations", { customer, kind: "undocumented_port", source: plugin });
    const found = await list(aster.id);
    expect(found.error, found.text).toBeUndefined();
    expect(found.value?.items).toMatchObject([{ id: one.id, port: 8443, assetId: one.asset, status: "open" }]);
    expect((await list(orbit.id)).error).toBeTruthy();
    const get = (id: string) => use(agent, "get_asset_observations", { asset: one.asset, observationId: id });
    expect((await get(other.id)).error).toBeTruthy();
    expect((await get(one.id)).value?.history).toHaveLength(3);
    const endpoint = "/api/inventory/assets/" + one.asset + "/observations";
    expect((await admin.get(endpoint + "?observationId=" + other.id)).status()).toBe(404);
    await page.goto("/inventory/" + one.asset);
    await hydrated(page);
    await expect(page.getByRole("button", { name: /Review observations/i })).toContainText("2 active observations");
    await shot("ports");
    await page.getByRole("button", { name: /Review observations/i }).click();
    await expect(page.getByText("Undocumented open port", { exact: true })).toBeVisible();
    await shot("asset");
    const panel = page.locator("article").filter({ hasText: "Undocumented open port" }).last();
    await panel.getByRole("button", { name: "History", exact: true }).click();
    await expect(panel.getByText("Reopened", { exact: true })).toBeVisible();
    if (mobile) await panel.evaluate(el => el.scrollIntoView({ block: "center" }));
    await shot("history");
    await panel.getByRole("button", { name: "Acknowledge", exact: true }).click();
    await expect(panel.getByText("Acknowledged", { exact: true })).toBeVisible();
    const result = await get(one.id);
    expect(result.value?.history).toHaveLength(4);
    expect(result.value?.items).toMatchObject([{ status: "acknowledged", revision: 4 }]);
    const stale = await admin.post(endpoint, { data: { action: "acknowledge", revision: 3, observationId: one.id } });
    expect(stale.status()).toBe(409);
    expect(await stale.json()).toMatchObject({
      statusMessage: "This observation changed. Review the latest status and try again.",
      data: { say: { key: "errors.inventory.observations.stale" } },
    });
    await panel.getByRole("button", { name: "Reopen", exact: true }).click();
    await expect(panel.getByText("Needs review", { exact: true })).toBeVisible();
  } finally {
    await agent.dispose();
    await admin.dispose();
    for (const c of [aster, orbit]) await db.transaction(async tx => {
      await deleteInventoryOf(tx, c.id);
      await tx.Customer.where({ id: c.id }).deleteFirst();
    });
    const ids = (await db.User.where({ name }).select("id").all()).map(u => u.id);
    await db.InventorySource.where(s => s.key.in([src.key, ...ids.map(id => "agent:" + id)])).deleteAndCount();
    await db.ActivityEvent.where(a => a.actorId.in(ids)).deleteAndCount();
    await db.ApiToken.where(t => contains(t.name, mark)).deleteAndCount();
    await db.User.where(u => u.id.in(ids)).deleteAndCount();
  }
});
