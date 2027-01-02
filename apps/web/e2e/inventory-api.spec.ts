import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { closeDb, db, contains, there } from "@flawtrail/db";
import { deleteInventoryOf } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { rpc, use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

// An agent in the asset inventory, from the dialog where its key is made to what it reports over REST and MCP: one customer
// has the same address as another, and the agent was only let in to the first. Who may do what is in
// test/agent-inventory.test.ts.

const mark = randomBytes(4).toString("hex");
const NAME = `Recon ${mark}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const contexts: APIRequestContext[] = [];
let admin: APIRequestContext;
let withKey: (secret: string) => Promise<APIRequestContext>;
let aster: { id: string; name: string; key: string };
let orbit: typeof aster;

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  contexts.push(admin);
  withKey = async (secret) => {
    const c = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
    contexts.push(c);
    return c;
  };
  const make = (name: string, key: string) => db.Customer.select("id", "name", "key").create({ name: `${name} ${mark}`, key: `${key}${mark}`.toUpperCase() });
  aster = await make("Aster AS", "A");
  orbit = await make("Orbit AS", "O");
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  for (const { id } of await db.Customer.where((c) => contains(c.name, mark)).select("id").all())
    await db.transaction(async (tx) => {
      await deleteInventoryOf(tx, id);
      await tx.Customer.where({ id }).deleteFirst();
    });
  const agents = (await db.User.where((u) => contains(u.name, mark)).select("id").all()).map((u) => u.id);
  await db.InventorySource.where((s) => s.key.in(agents.map((id) => `agent:${id}`))).deleteAndCount();
  await db.ActivityEvent.where((a) => a.actorId.in(agents)).deleteAndCount();
  await db.ApiToken.where((t) => contains(t.name, mark)).deleteAndCount();
  await db.User.where((u) => u.id.in(agents)).deleteAndCount();
});
test.afterAll(() => closeDb());

const host = { type: "ip", value: "10.42.16.24", services: [{ port: 443, name: "https" }] };
const report = (assets: object[], more: object = {}) => ({ format: "flawtrail.inventory/1", assets, ...more });
const ok = async <T = Record<string, unknown>>(r: APIResponse): Promise<T> => {
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
};
type Found = { total: number; assets: { id: string; name: string }[] };

test("an agent is let in to one customer's inventory, reports to it and reads it", async ({ page }) => {
  await page.goto("/settings/agents");
  await hydrated(page);
  await page.getByRole("button", { name: "New agent" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New agent" });
  const create = dialog.getByRole("button", { name: "Create agent" });
  await dialog.getByLabel("Name", { exact: true }).fill(NAME);
  const box = (name: string) => dialog.getByRole("checkbox", { name });

  // Off until somebody chooses it, and then whose has to be said. No engagement is needed for that.
  await expect(box("Add to the asset inventory")).not.toBeChecked();
  await expect(box("Read the asset inventory")).not.toBeChecked();
  await expect(dialog.getByLabel("Find a customer")).toHaveCount(0);
  await dialog.getByText("Add to the asset inventory", { exact: true }).click();
  await expect(dialog.getByText("It can only add assets.", { exact: false })).toBeVisible();
  await dialog.getByText("Read the asset inventory", { exact: true }).click();
  await expect(dialog.getByText("It can only add assets.", { exact: false })).toHaveCount(0);
  await expect(create).toBeDisabled();
  await dialog.getByLabel("Find a customer").fill(aster.name);
  await dialog.getByText(aster.name, { exact: true }).click();
  await expect(create).toBeEnabled();
  await expectNoHorizontalOverflow(page);
  await expectUsable(page, "a new agent for the asset inventory");
  await create.click();

  const done = page.getByRole("dialog", { name: "Copy your API key" });
  await expect(done).toContainText(aster.name);
  const secret = (await done.locator("code").first().innerText()).trim();
  await done.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("listitem").or(page.getByRole("row")).filter({ hasText: NAME }).first()).toBeVisible();

  const agent = await withKey(secret);
  const me = await ok<{ inventories: { id: string }[] }>(await agent.get("/api/v1/me"));
  expect(me.inventories.map((i) => i.id)).toEqual([aster.id]);
  const search = async (q = "") => ok<Found>(await agent.get(`/api/v1/inventory/assets${q}`));

  // The first report of a new address waits for a person.
  const first = await ok<{ counts: { review: number } }>(await agent.post("/api/v1/inventory/assets", { data: report([host]) }));
  expect(first.counts.review).toBe(1);
  expect((await search()).total).toBe(0);

  // Once its source is trusted with new assets, they go in at once, and the same again changes nothing.
  const { id } = there(await db.User.where({ name: NAME }).select("id").first());
  const source = there(await db.InventorySource.where({ key: `agent:${id}` }).first());
  await db.InventorySource.where({ id: source.id }).updateFirst({ rules: { ...(source.rules as object), creates: "auto" } });
  const again = await ok<{ counts: { created: number } }>(await agent.post("/api/v1/inventory/assets", { data: report([host], { run: { id: `run-${mark}` } }) }));
  expect(again.counts.created).toBe(1);
  await ok(await agent.post("/api/v1/inventory/assets", { data: report([host], { run: { id: `run-${mark}` } }) }));
  const found = await search("?q=10.42.16.24");
  expect(found.total).toBe(1);
  const asset = found.assets[0]!.id;

  // The other customer has the same address, and for this key there is no such customer.
  const elsewhere = await agent.post("/api/v1/inventory/assets", { data: report([host], { customer: orbit.key }) });
  const nowhere = await agent.post("/api/v1/inventory/assets", { data: report([host], { customer: `NONE${mark}` }) });
  expect([elsewhere.status(), nowhere.status()]).toEqual([404, 404]);
  expect(((await elsewhere.json()) as { error: string }).error).toBe(((await nowhere.json()) as { error: string }).error);
  expect(await db.InventoryAsset.where({ customerId: orbit.id }).select("id").all()).toEqual([]);

  // A screenshot, and what is said about it. The picture itself isn't given out.
  const shot = await ok<{ screenshotId: string; already: boolean }>(await agent.post(`/api/v1/inventory/assets/${asset}/images`, { multipart: { file: { name: "login.png", mimeType: "image/png", buffer: PNG }, about: JSON.stringify({ caption: "The sign-in page", service: "443" }) } }));
  expect(shot.already).toBe(false);
  const { screenshots } = await ok<{ screenshots: { caption: string; service: { port: number }; shared: boolean }[] }>(await agent.get(`/api/v1/inventory/assets/${asset}/images`));
  expect(screenshots).toEqual([expect.objectContaining({ caption: "The sign-in page", service: expect.objectContaining({ port: 443 }), shared: false })]);
  expect((await agent.get(`/api/inventory/images/${shot.screenshotId}/picture`)).status()).toBe(401);

  // A scanner's file: one host is known, and one is new.
  const xml = (ips: string[]) => `<?xml version="1.0"?><nmaprun scanner="nmap" args="nmap -oX - 10.42.16.0/28"><scaninfo type="syn" protocol="tcp" services="443"/>${ips.map((ip) => `<host><status state="up"/><address addr="${ip}" addrtype="ipv4"/><ports><port protocol="tcp" portid="443"><state state="open"/><service name="https"/></port></ports></host>`).join("")}<runstats><finished exit="success"/></runstats></nmaprun>`;
  const scan = await ok<{ format: string; counts: { created: number }; run: { id: string } }>(await agent.post("/api/v1/inventory/import?name=scan.xml", { headers: { "content-type": "application/xml" }, data: xml(["10.42.16.24", "10.42.16.30"]) }));
  expect(scan).toMatchObject({ format: "Nmap", counts: { created: 1 } });
  expect(await ok(await agent.get(`/api/v1/inventory/runs/${scan.run.id}`))).toMatchObject({ state: "done", total: 2 });

  // The same over MCP, with the tools for it and no others for engagements it doesn't have.
  const { tools } = await rpc<{ tools: { name: string }[] }>(agent, "tools/list");
  expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["search_assets", "get_asset", "report_assets", "import_inventory_scan", "add_asset_screenshot", "list_inventories"]));
  expect((await use(agent, "search_assets", { q: "10.42.16.24" })).text).toContain("10.42.16.24");
  expect((await use(agent, "get_asset", { asset: "10.42.16.24" })).text).toContain("443");
  expect((await use(agent, "get_asset", { asset: "10.42.16.24", customer: orbit.key })).error).toBeTruthy();
  expect((await use(agent, "report_assets", { assets: [{ type: "ip", value: "10.42.16.25" }] })).error).toBeUndefined();
  expect((await search()).total).toBe(3);
  // Files are sent with a command that the tool hands out.
  const put = async (tool: string, args: object, name: string, file: Buffer) => {
    const { header } = JSON.parse((await use(agent, tool, args)).text) as { header: string };
    return ok(await agent.put(`/api/uploads/${name}`, { headers: { authorization: header.replace("Authorization: ", "") }, data: file }));
  };
  expect(await put("add_asset_screenshot", { asset: "10.42.16.24", caption: "The status page" }, "status.png", PNG)).toMatchObject({ assetId: asset, already: false });
  expect(await put("import_inventory_scan", {}, "scan.xml", Buffer.from(xml(["10.42.16.31"])))).toMatchObject({ format: "Nmap", counts: { created: 1 } });
  expect((await search()).total).toBe(4);

  // Only the worker asks about a key.
  expect((await agent.get("/api/inventory/import/some-job/key")).status()).toBe(401);

  // Revoked: nothing more, at once.
  await db.ApiToken.where({ userId: id }).updateAndCount({ revokedAt: new Date() });
  expect((await agent.get("/api/v1/inventory/assets")).status()).toBe(401);
});

test("a key that only adds hears nothing about what is there, and other keys see nothing of the inventory", async () => {
  const issue = async (name: string, rights: string[], inventoryOf: string[]) => {
    const { token } = await ok<{ token: { secret: string } }>(await admin.post("/api/agents", { data: { name: `${name} ${mark}`, token: { name: `${name} ${mark}`, rights, all: false, engagementIds: [], inventoryOf, expiresInDays: 1 } } }));
    return withKey(token.secret);
  };
  const scanner = await issue("Scanner", ["inventory"], [aster.id]);
  const sent = await scanner.post("/api/v1/inventory/assets", { data: report([host, { type: "ip", value: "10.42.16.999" }]) });
  const said = await sent.text();
  expect(sent.ok(), said).toBe(true);
  expect(said).not.toMatch(/created|enriched|unchanged|"review"|assetId/);
  expect((await scanner.get("/api/v1/inventory/assets")).status()).toBe(403);
  expect((await rpc<{ tools: { name: string }[] }>(scanner, "tools/list")).tools.map((t) => t.name).filter((n) => /asset|inventor/.test(n)).sort()).toEqual(["import_inventory_scan", "list_inventories", "report_assets"]);

  // The seeded agent works in engagements and was never let in here.
  const { id } = ((await (await admin.get("/api/agents")).json()) as { id: string; name: string }[]).find((a) => a.name === "Recon agent")!;
  const issued = await ok<{ secret: string }>(await admin.post(`/api/agents/${id}/tokens`, { data: { name: `Engagements ${mark}`, rights: ["findings"], all: true, engagementIds: [], expiresInDays: 1 } }));
  const other = await withKey(issued.secret);
  expect((await other.get("/api/v1/inventory/assets")).status()).toBe(403);
  expect((await other.post("/api/v1/inventory/assets", { data: report([host], { customer: aster.key }) })).status()).toBe(403);
  expect((await rpc<{ tools: { name: string }[] }>(other, "tools/list")).tools.map((t) => t.name).filter((n) => /asset|inventor/.test(n))).toEqual([]);
});

async function reportingAgent() {
  const { token } = await ok<{ token: { secret: string } }>(await admin.post("/api/agents", {
    data: { name: NAME, token: { name: NAME, rights: ["inventory", "inventory_read"], all: false, engagementIds: [], inventoryOf: [aster.id], expiresInDays: 1 } },
  }));
  const agent = await withKey(token.secret);
  const url = "/api/v1/inventory/assets";
  await ok(await agent.post(url, { data: report([host]) }));
  const { id } = there(await db.User.where({ name: NAME }).select("id").first());
  const source = there(await db.InventorySource.where({ key: `agent:${id}` }).first());
  await db.InventorySource.where({ id: source.id }).updateFirst({ rules: { ...(source.rules as object), creates: "auto" } });
  return { agent, url };
}

test("method-specific routes from scanners and MCP keep samples out of summaries", async ({ page }, info) => {
  const { agent, url } = await reportingAgent();
  const service = (endpoints: object[]) => ({ ...host, hostname: "api.aster.example", services: [{ port: 443, name: "https", tls: true, endpoints }] });
  const path = "/v1/accounts/{id}";
  const route = { host: "api.aster.example", path, auth: "required", apiVersion: "v1", method: "GET" };
  const read = {
    ...route, summary: "Retrieve an account",
    responses: [{ status: 200, reason: "OK" }],
    openapi: { operationId: "getAccount", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Account details" } } },
    responseSample: { id: "acct_4127", status: "active", currency: "NOK", plan: "Business", contact: { email: "sample@example.org" } },
  };
  const send = (endpoints: object[]) => agent.post(url, { data: report([service(endpoints)]) }).then(ok);
  await send([read]);
  const result = await use(agent, "report_assets", { assets: [service([
    { ...route, responses: [{ status: 200, reason: "OK" }] },
    { ...route, method: "PATCH", summary: "Update account details", responses: [{ status: 204 }] },
  ])] });
  expect(result.error, result.text).toBeUndefined();
  const asset = (await ok<Found>(await agent.get(url))).assets[0]!.id;
  const detail = `/api/inventory/assets/${asset}`;
  const { asset: data } = await ok<{ asset: { services: { endpoints: { method: string; id: string }[] }[] } }>(await admin.get(detail));
  const rows = data.services[0]!.endpoints;
  expect(rows.map(e => e.method)).toEqual(["GET", "PATCH"]);
  const endpoint = rows.find(e => e.method === "GET")!.id;
  const sample = `${detail}/routes/${endpoint}?part=sample`;
  expect((await ok<{ text: string }>(await admin.get(sample))).text).toContain("[removed]");
  expect((await agent.get(sample)).status()).toBe(401);
  expect(JSON.stringify(data)).not.toMatch(/acct_4127|getAccount/);
  const exported = await ok<{ json: string }>(await admin.get(detail + "/json"));
  expect(exported.json).toContain("PATCH");
  expect(exported.json).not.toMatch(/acct_4127|getAccount/);
  expect((await use(agent, "get_asset", { asset: host.value })).text).not.toMatch(/acct_4127|getAccount/);

  const requested: string[] = [];
  page.on("request", (r) => {
    const address = new URL(r.url());
    if (address.pathname.startsWith(detail + "/routes/")) requested.push(address.searchParams.get("part") ?? "");
  });
  await page.goto(`/inventory/${asset}?tab=routes`);
  await hydrated(page);
  await page.getByRole("button", { name: /Retrieve an account/ }).click();
  await expect(page.locator(".route-info .cm-editor")).toHaveCount(0);
  expect(requested).toEqual([]);
  await page.getByRole("tab", { name: "OpenAPI" }).click();
  await expect(page.locator(".route-info .cm-content")).toContainText("getAccount");
  await page.getByRole("tab", { name: "Response" }).click();
  await expect(page.locator(".route-info .cm-content")).toContainText("acct_4127");
  await expectNoHorizontalOverflow(page);
  await expect(page.locator(".route-info .cm-line span").first()).toBeVisible();
  expect(requested).toEqual(["schema", "sample"]);
  await expectUsable(page, "API route response sample");
  await page.getByRole("tab", { name: "OpenAPI" }).click();
  const whole = page.waitForEvent("download");
  await page.locator(".route-info").getByRole("button", { name: "Download" }).click();
  await page.getByRole("menuitem", { name: /Observed routes/ }).click();
  expect(JSON.parse(await readFile(await (await whole).path(), "utf8"))).toMatchObject({ openapi: "3.1.0", paths: { [path]: { get: read.openapi } } });
  if (info.project.name === "mobile") await page.getByRole("button", { name: "All routes" }).click();
  await page.getByRole("combobox", { name: "HTTP method" }).click();
  await page.getByRole("option", { name: "PATCH", exact: true }).click();
  await expect(page.getByRole("button", { name: /Retrieve an account/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Update account details/ })).toBeVisible();
  const tool = async (args: object = {}) => {
    const answer = await use(agent, "get_route_history", { asset: host.value, method: "GET", path, host: route.host, ...args });
    expect(answer.error, answer.text).toBeUndefined();
    expect(answer.text).not.toMatch(/acct_4127|getAccount|sample@example|responseSample/);
    return JSON.parse(answer.text);
  };
  // Key order, retries and partial reports must not create a new version or imply removal.
  const { operationId, parameters, responses } = read.openapi;
  await send([{ ...read, openapi: { responses, parameters, operationId } }]);
  await send([{ ...route, method: "PATCH" }]);
  expect((await tool()).revisions).toHaveLength(1);
  const latest = {
    parameters: [{ ...parameters[0], schema: { type: "integer" } }],
    responses: { ...responses, "410": { description: "Retired" } }, deprecated: true,
  };
  await send([{ ...route, openapi: latest }]);
  const compare = { asset: host.value, path, method: "GET", from: 1, to: 2 };
  const answer = await use(agent, "get_route_schema_diff", compare);
  expect(answer.error, answer.text).toBeUndefined();
  expect(answer.text).not.toMatch(/acct_4127|getAccount|Retired|responseSample/);
  expect(JSON.parse(answer.text)).toMatchObject({
    counts: { added: 2, removed: 1, changed: 1 },
    changes: expect.arrayContaining([
      expect.objectContaining({ kind: "added", path: "/responses/410" }),
      expect.objectContaining({ kind: "removed", path: "/operationId" }),
      expect.objectContaining({ kind: "changed", path: "/parameters/0/schema/type", before: "string", after: "integer" }),
    ]),
  });
  for (const wrong of [{ customer: orbit.key }, { method: "PATCH" }, { to: 99 }]) {
    expect((await use(agent, "get_route_schema_diff", { ...compare, ...wrong })).error).toBeTruthy();
  }
  const file = `${detail}/routes/${endpoint}?part=`;
  expect((await agent.get(file + "openapi")).status()).toBe(401);
  expect((await admin.get(file + "diff&from=1&to=99")).status()).toBe(404);
  expect((await admin.get(file + "download&version=99")).status()).toBe(404);
  await send([{ ...route, method: "PATCH", openapi: { operationId: "patchAccount" } },
    { ...route, host: "other.aster.example", openapi: { operationId: "differentHost" } }]);
  // An unqualified path now has two hosts. Scope all further lookups to the original host.
  expect((await use(agent, "get_route_schema_diff", compare)).error).toBeTruthy();
  const apiFile = await admin.get(file + "openapi");
  expect(apiFile.headers()["content-disposition"]).toContain("attachment");
  expect(apiFile.headers()["cache-control"]).toContain("no-store");
  expect((await apiFile.json()).paths).toEqual({ [path]: { get: latest, patch: { operationId: "patchAccount" } } });
  const complete = { ...service([]), services: [{ port: 443, completeRoutesFor: route.host, endpoints: [{ ...route, method: "PATCH" }] }] };
  await ok(await agent.post(url, { data: report([complete]) }));
  expect((await tool()).revisions[0]).toMatchObject({ version: 3, state: "missing", schemaVersion: 2 });
  const removal = await use(agent, "report_assets", { assets: [service([{ ...route, routeState: "removed", responses: [{ status: 410 }] }])] });
  expect(removal.error, removal.text).toBeUndefined();
  await send([{ ...route, observedAt: "2023-01-02T10:00:00Z" }]);
  const history = await tool();
  expect(history.current).toMatchObject({ state: "removed", version: 4, schemaVersion: 2 });
  expect(history.revisions.map((r: { state: string }) => r.state)).toEqual(["removed", "missing", "observed", "observed"]);
  expect(history.revisions[0]).toMatchObject({ version: 4, status: 410, schemaVersion: 2 });
  expect((await tool({ before: 3 })).revisions).toHaveLength(2);
  expect((await tool({ method: "POST" })).result).toBe("unknown");
  expect((await use(agent, "get_route_history", { asset: host.value, path, method: "GET", customer: orbit.key })).error).toBeTruthy();
  expect((await db.InventoryRouteRevision.where({ endpointId: endpoint }).select("operation").all()).filter(r => r.operation)).toHaveLength(2);

  await page.reload();
  await hydrated(page);
  await page.getByRole("button", { name: /Reported removed/ }).click();
  const pane = page.locator(".route-info");
  await pane.getByRole("tab", { name: "History" }).click();
  await expect(pane.getByRole("listitem")).toHaveCount(4);
  await expect(pane).toContainText("Missing from inventory");
  await expectNoHorizontalOverflow(page);
  await expectUsable(page, "API route history");
  expect((await (await admin.get(file + "openapi")).json()).paths).toEqual({ [path]: { patch: { operationId: "patchAccount" } } });
  await pane.getByRole("button", { name: "Compare schemas" }).click();
  const diff = page.getByRole("dialog", { name: "Compare schemas" });
  await expect(diff).toContainText("2 Added");
  await expect(diff).toContainText("/parameters/0/schema/type");
  await expect(diff).toContainText("getAccount");
  await expectNoHorizontalOverflow(page);
  await expectUsable(page, "API schema comparison");
  await diff.getByRole("button", { name: "Swap versions" }).click();
  await expect(diff).toContainText("2 Removed");
  await diff.getByRole("combobox", { name: "To", exact: true }).click();
  await page.getByRole("option", { name: /v2 ·/ }).click();
  await expect(diff).toContainText("No schema changes");
  await page.keyboard.press("Escape");
  await expect(diff).toBeHidden();
  await pane.getByRole("button", { name: "OpenAPI · v1", exact: true }).click();
  await expect(pane.locator(".cm-content")).toContainText('"getAccount"');
  const saved = page.waitForEvent("download");
  await pane.getByRole("button", { name: "Download v1" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(/-v1\.json$/);
  expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual(read.openapi);
  await send([read]);
  expect((await tool()).revisions[0].changes).toContain("restored");
  await send([{ ...route, responseSample: null }]);
  expect((await admin.get(sample)).status()).toBe(404);
  // Cross an export batch boundary between two methods of the same path.
  const batch = Array.from({ length: 31 }, (_, i) => ({ ...route, path: "/items/" + i, openapi: { operationId: "item" + i } }));
  await send(batch);
  const paths = (await (await admin.get(file + "openapi")).json()).paths;
  expect(Object.keys(paths)).toHaveLength(32);
  expect(paths[path]).toEqual({ get: read.openapi, patch: { operationId: "patchAccount" } });
  for (const row of batch) expect(paths[row.path]).toEqual({ get: row.openapi });
});

test("original API documents round trip across UI, scanner and MCP with isolated version histories", async ({ page }) => {
  const { agent, url } = await reportingAgent();
  await ok(await agent.post(url, { data: report([{ ...host, hostname: "api.aster.example" }]) }));
  const asset = (await ok<Found>(await agent.get(url))).assets[0]!.id;
  const scope = { asset, port: 443, host: "api.aster.example" };
  const first = "\uFEFF# Approved release\r\nopenapi: 3.1.0\r\ninfo: { title: Aster, version: '1' }\r\npaths:\r\n  /api/secret-path:\r\n    get: { responses: {} }\r\n  /orders:\r\n    post: { summary: First, responses: {} }\r\n";
  const next = JSON.stringify({ openapi: "3.1.0", info: { title: "Aster", version: "2" }, paths: {
    "/orders": { post: { summary: "New order", responses: {} }, get: { responses: {} } },
  }, components: { schemas: { Receipt: { type: "string", example: "original-only" } } } }, null, 2) + "\n";
  await page.goto(`/inventory/${asset}?tab=routes`);
  await hydrated(page);
  const panel = page.getByRole("region", { name: "API schema", exact: true });
  await panel.getByRole("button", { name: "Upload OpenAPI" }).click();
  const form = page.getByRole("dialog", { name: "Upload OpenAPI" });
  await form.getByLabel("Host", { exact: true }).fill(scope.host);
  await form.locator("input[type=file]").setInputFiles({ name: "release.yaml", mimeType: "application/yaml", buffer: Buffer.from(first) });
  await form.getByRole("button", { name: "Upload a version" }).click();
  await expect(panel.getByRole("button", { name: "Download v1" })).toBeVisible();
  const upload = `${url}/${asset}/schemas`;
  const data = { host: scope.host, port: 443, original: next };
  const results = await Promise.all([agent.post(upload, { data }).then(ok), agent.post(upload, { data }).then(ok)]);
  expect(results.map(r => r.already).sort()).toEqual([false, true]);
  const apiId = results[0]!.apiId;
  expect(results[1]).toMatchObject({ apiId, version: 2, routes: 2 });
  const again = await use(agent, "report_api_schema", { ...scope, original: next });
  expect(again.error, again.text).toBeUndefined();
  expect(JSON.parse(again.text)).toMatchObject({ already: true, version: 2 });
  const listed = await use(agent, "get_api_schema_history", { asset });
  expect(listed.text).not.toMatch(/original-only|Approved release|New order/);
  const versions = JSON.parse(listed.text).versions;
  expect(versions).toHaveLength(2);
  expect(versions[0]).toMatchObject({ version: 2, format: "json", routes: 2 });
  expect(versions[1]).toMatchObject({ version: 1, format: "yaml", routes: 2 });
  const link = versions[0].downloadForUser as string;
  const local = new URL(link, "https://example.invalid");
  const target = local.pathname + local.search;
  expect((await agent.get(target)).status()).toBe(401);
  expect(await (await admin.get(target)).body()).toEqual(Buffer.from(next));
  expect((await admin.get(target.replace("version=2", "version=99"))).status()).toBe(404);
  const diff = { asset, apiId, from: 1, to: 2 };
  const changed = await use(agent, "get_api_schema_diff", diff);
  expect(changed.text).not.toMatch(/original-only|Approved release|New order/);
  expect(JSON.parse(changed.text)).toMatchObject({ counts: { added: 1, removed: 1, changed: 1 } });
  const lookup = await use(agent, "get_api_schema_diff", { ...diff, method: "GET", path: "/api/secret-path" });
  expect(JSON.parse(lookup.text)).toMatchObject({ presence: { from: true, to: false }, changes: [{ kind: "removed" }] });
  expect((await use(agent, "get_api_schema_diff", { ...diff, asset: host.value, customer: orbit.key })).error).toBeTruthy();
  expect((await use(agent, "get_api_schema_diff", { ...diff, apiId: "unknown" })).error).toBeTruthy();
  expect(await (await admin.get("/api/inventory/assets/" + asset)).text()).not.toMatch(/original-only|Approved release|New order/);

  await page.reload();
  await hydrated(page);
  await panel.getByRole("button", { name: "Compare" }).click();
  const dialog = page.getByRole("dialog", { name: "Compare API versions" });
  await expect(dialog.getByRole("listitem")).toHaveCount(3);
  await expectNoHorizontalOverflow(page);
  await expectUsable(page, "API version comparison");
  await dialog.getByRole("button", { name: "1 Removed" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await expect(dialog.getByRole("listitem")).toContainText("/api/secret-path");
  await page.keyboard.press("Escape");
  await panel.getByRole("combobox", { name: "Saved version" }).click();
  await page.getByRole("option", { name: /v1 ·/ }).click();
  const saved = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download v1" }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toMatch(/-v1\.yaml$/);
  expect(await readFile(await file.path())).toEqual(Buffer.from(first));
  await expectNoHorizontalOverflow(page);
});
