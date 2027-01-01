import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WIDGET_IDS, type Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, json, there } from "@flawtrail/db";
import { addInventoryDefaults, giveByItself, mergeAssets, savePolicy, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";

// A finding on an asset is only there for whoever may open the finding. Everything that the inventory can be asked is asked
// by somebody who may do everything there and nothing in engagements, and by somebody who may open the finding. Against a real
// PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_findings_test");
const { account, ask, emptied } = await import("./endpoints");
const { requireApiToken } = await import("../server/utils/auth");
const { checkToken, issueToken, newTokenSchema } = await import("../server/utils/agent-tokens");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
vi.stubGlobal("askedForByPerson", () => {});
vi.stubGlobal("throttle", async () => {});
vi.stubGlobal("setHeader", () => {});
vi.stubGlobal("setResponseHeaders", () => {});
vi.stubGlobal("getHeader", (e: { headers: Record<string, string> }, name: string) => e.headers[name]);
vi.stubGlobal("keptIp", () => "203.0.113.7");
vi.stubGlobal("getUserSession", async () => ({}));
/** Of an agent, by who of the two asks: one for the inventory alone, and one for the engagement as well. */
const keys: Record<string, string> = {};
vi.stubGlobal("requireApiToken", (e: { as: string }, need: "inventory") => requireApiToken({ headers: { authorization: `Bearer ${keys[e.as]}` }, context: {} } as never, need));

const API = join(import.meta.dirname, "../server/api");
const routes = readdirSync(API, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/")).filter((f) => /^(v1\/)?inventory\/.*\.get\.ts$/.test(f)).map((f) => f.slice(0, -3)).sort();
/** Those that answer with a file as it was put in, or with how far something is that this person started. */
const OTHERS = ["inventory/bulk/[id]/index.get", "inventory/images/[id]/original.get", "inventory/images/[id]/picture.get", "inventory/import/[id].get", "inventory/import/[id]/key.get", "inventory/records/[id].get"];
const PORTAL = "10.42.16.24";
const TITLE = "Zebra tokens can be used twice";

describe.skipIf(!process.env.TEST_DATABASE_URL)("a finding in the inventory", () => {
  let aster: string;
  let portal: string;
  let endpoint: string;
  let spare: string;
  let findingId: string;
  let traces: string[];
  let calls: Record<string, { id?: string; params?: Record<string, string>; query?: Record<string, unknown> }[]>;

  const give = async (assets: AssetReport[]) => takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" }), customerId: aster, assets });
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first()).id;
  /** All that this person gets, as text. A file is read to its end. */
  async function said(as: string, path: string): Promise<string> {
    const out: string[] = [];
    for (const call of calls[path]!) {
      const res = new Writable({ write: (part, _, done) => (out.push(String(part)), done()) });
      out.push(JSON.stringify((await ask(path, { as, ...call, headers: {}, node: { res } } as never)) ?? ""));
    }
    return out.join("\n");
  }

  beforeAll(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    const all: Permission[] = ["inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage", "inventory.export", "inventory.originals", "systems.view_all"];
    await role("reader", all);
    await role("viewer", ["inventory.view_all"]);
    await role("lead", [...all, "engagements.view_all", "engagements.manage", "findings.write", "agents.manage"]);
    await role("agent", ["agent.submit"]);
    for (const id of ["reader", "lead", "viewer"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId: id });
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster });
    await give([
      { type: "ip", value: PORTAL, hostname: "portal-01", system: "PORTAL", services: [{ port: 443, name: "https", product: "nginx", version: "1.24", endpoints: [
        { method: "GET", path: "/v1/status", openapi: { operationId: "readStatus" }, responseSample: { status: "operational" } },
      ] }] },
      { type: "ip", value: "10.42.16.99" },
      { type: "ip", value: "10.42.16.98" },
      { type: "network", value: "10.42.16.0/24" },
    ]);
    [portal, spare] = [await asset(PORTAL), await asset("10.42.16.99")];

    // Not delivered: only for who works on the engagement.
    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    const e = await db.Engagement.create({ code: "QUAGGA-7", title: "Okapi review", type: "web_app", status: "active", customerId: aster, themeId: theme.id, createdById: "lead" });
    const f = await db.Finding.create({ engagementId: e.id, number: 3, title: TITLE, severity: "critical", state: "ready", tags: ["gnu-tag"], affected: [`${PORTAL}:8443`], createdById: "lead" });
    findingId = f.id;
    const service = there(await db.InventoryService.where({ assetId: portal, port: 443 }).first()).id;
    endpoint = there(await db.InventoryEndpoint.where({ serviceId: service, method: "GET" }).first()).id;
    for (const [assetId, serviceId] of [[portal, ""], [portal, service], [spare, ""]] as const) await db.InventoryFinding.create({ key: `${f.id}:${assetId}:${serviceId}:`, findingId: f.id, assetId, serviceId: serviceId || null, createdById: "lead" });
    // A screenshot that was copied from its evidence, and one that was copied to it.
    const file = await db.Asset.create({ path: "a.png", mime: "image/png", size: 10, sha256: "ab".repeat(32), kind: "inventory", originalName: "portal.png", createdById: "lead" } as never);
    const evidence = await db.Evidence.create({ findingId: f.id, kind: "image", caption: "Ibex picture", assetId: file.id, createdById: "lead" });
    await db.InventoryImage.create({ assetId: portal, fileId: file.id, caption: "Sign-in page", evidenceId: evidence.id });
    await db.InventoryImage.create({ assetId: portal, fileId: file.id, caption: "Start page", sharedAs: json([{ findingId: f.id, evidenceId: evidence.id, at: new Date().toISOString(), byId: "lead" }]) });
    // A key can do what its person may at most, and here less.
    await db.User.create({ id: "recon", email: "recon@fjord.example", name: "Recon", roleId: "agent", kind: "agent", ownerId: "lead" });
    await db.EngagementMember.create({ engagementId: e.id, userId: "recon", role: "agent" });
    const lead = await account("lead");
    for (const [as, rights, engagementIds] of [["reader", ["inventory", "inventory_read"], []], ["lead", ["inventory", "inventory_read", "findings"], [e.id]]] as const) {
      const b = newTokenSchema.parse({ name: "Key", rights, all: false, inventoryOf: [aster], engagementIds });
      const on = await checkToken(lead, b, "recon", lead);
      keys[as] = (await db.transaction((tx) => issueToken(tx, lead, { id: "recon", name: "Recon" }, b, on))).secret;
    }
    // What it says about the asset waits for somebody.
    await savePolicy(db, { customerId: null, set: { findings: { mode: "review", creates: true, fields: ["software", "tags"], states: ["ready"] } }, reset: [] });
    await giveByItself(db, f.id);
    expect((await db.InventoryProposal.where({ findingId: f.id }).select("id").all()).length).toBeGreaterThan(0);
    const { mergeId } = await mergeAssets(db, portal, spare, { byId: "lead", why: "" } as Parameters<typeof mergeAssets>[3]);

    const customer = { customer: aster };
    const sources = await db.InventorySource.where((s) => s.kind.in(["import", "finding"])).select("id").all();
    const own = there(await db.InventorySource.where({ key: "agent:recon" }).first());
    const run = await db.InventoryRun.create({ sourceId: sources[0]!.id, customerId: aster, format: "nmap", state: "done", startedById: "lead" });
    await db.InventoryChange.where({ assetId: portal }).updateAndCount({ runId: run.id });
    const changes = await db.InventoryChange.where({ assetId: portal }).select("id").all();
    const { FACETS } = await import("../server/utils/inventory/facets");
    const net = { ...customer, space: there(await db.InventoryAsset.first({ id: portal })).spaceId, net: "10.42.16.0/24" };
    const one = [{ id: portal }];
    traces = [TITLE, "Zebra", f.id, evidence.id, e.id, "QUAGGA", "Okapi", "gnu-tag", "Ibex"];
    calls = {
      "inventory/affected.get": [{ query: { ...customer, software: "nginx" } }],
      "inventory/assets/[id]/findings.get": [{ id: portal }, { id: portal, query: { q: "Zebra" } }],
      "inventory/assets/[id]/history.get": one,
      "inventory/assets/[id]/history/[change].get": changes.map((c) => ({ id: portal, params: { change: c.id } })),
      "inventory/assets/[id]/schemas.get": [{ id: portal, query: { part: "list" } }],
      "inventory/assets/[id]/graph.get": one,
      "inventory/assets/[id]/relationships.get": one,
      "inventory/assets/[id]/observations.get": one,
      "inventory/assets/[id]/images.get": one,
      "inventory/assets/[id]/index.get": one,
      "inventory/assets/[id]/json.get": one,
      "inventory/assets/[id]/merge/index.get": [{ id: portal, query: { with: await asset("10.42.16.98") } }],
      "inventory/assets/[id]/routes/[endpoint].get": ["sample", "schema"].map((part) => ({ id: portal, params: { endpoint }, query: { part } })),
      "inventory/assets/[id]/separate.get": one,
      "inventory/assets/index.get": [{ query: customer }, { query: { ...customer, q: "Zebra" } }],
      "inventory/changes.get": [{ query: { ...customer, all: "1" } }],
      "inventory/export/count.get": [{ query: { ...customer, format: "json" } }],
      "inventory/export/index.get": ["json", "csv"].map((format) => ({ query: { ...customer, format } })),
      "inventory/facets.get": FACETS.map((of) => ({ query: { ...customer, of } })),
      "inventory/fields.get": [{ query: customer }],
      "inventory/import/index.get": [{ query: customer }],
      "inventory/index.get": [{ query: customer }],
      "inventory/merges/[id]/index.get": [{ id: mergeId }],
      "inventory/networks.get": [{ query: net }],
      "inventory/place.get": [{ query: customer }],
      "inventory/review/ids.get": [{ query: customer }],
      "inventory/review/index.get": [{ query: customer }],
      "inventory/runs/[id].get": [{ id: run.id }],
      "inventory/settings/access/index.get": [{}],
      "inventory/settings/fields/index.get": [{}],
      "inventory/settings/index.get": [{}, { query: customer }],
      "inventory/settings/sources.get": [{}],
      "inventory/sources/[id]/index.get": sources.map((s) => ({ id: s.id, query: customer })),
      "inventory/sources/index.get": [{ query: customer }],
      "inventory/suggest.get": ["Zebra", "QUAGGA", "gnu"].map((like) => ({ query: { ...customer, like } })),
      "inventory/views/index.get": [{ query: customer }],
      "v1/inventory/assets/[id]/images.get": one,
      "v1/inventory/assets/[id]/index.get": one,
      "v1/inventory/assets/index.get": [{ query: customer }],
      "v1/inventory/export.get": [{ query: { ...customer, format: "json" } }],
      "v1/inventory/networks.get": [{ query: customer }],
      "v1/inventory/runs/[id].get": [{ id: (await db.InventoryRun.create({ sourceId: own.id, customerId: aster, state: "done" })).id }],
    };
  });
  afterAll(() => closeDb());

  it("is asked for everywhere", () => expect([...Object.keys(calls), ...OTHERS].sort()).toEqual(routes));

  it.each(routes.filter((r) => !OTHERS.includes(r)))("isn't there for who may not open it: %s", async (path) => {
    const text = await said("reader", path);
    for (const trace of traces) expect(text, trace).not.toContain(trace);
  });

  it("checks the asset and original-record permission separately for API route attachments", async () => {
    await expect(ask("inventory/assets/[id]/schemas.get", { as: "viewer", id: portal, query: { part: "download", apiId: "hidden", version: 1 } })).rejects.toMatchObject({ statusCode: 403 });
    const path = "inventory/assets/[id]/routes/[endpoint].get";
    const request = { as: "viewer", id: portal, params: { endpoint }, query: { part: "sample" } };
    await expect(ask(path, request)).rejects.toMatchObject({ statusCode: 403 });
    expect((await ask(path, { ...request, query: { part: "schema" } })).text).toContain("readStatus");
    expect((await ask(path, { ...request, as: "reader" })).text).toContain("operational");
    await expect(ask(path, { ...request, as: "reader", id: await asset("10.42.16.98") })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("is there for who may", async () => {
    for (const path of ["inventory/assets/[id]/index.get", "inventory/assets/[id]/findings.get", "inventory/assets/[id]/images.get", "inventory/review/index.get", "v1/inventory/assets/[id]/index.get"]) expect(await said("lead", path), path).toContain(TITLE);
    const reader = JSON.parse(await said("reader", "inventory/assets/[id]/index.get"));
    expect(reader.asset).toMatchObject({ key: PORTAL, findings: [], counts: { images: 2, review: 0 } });
    // What was copied is still a screenshot of the asset. Where from and where to isn't said.
    expect(await said("reader", "inventory/assets/[id]/images.get")).toContain("Sign-in page");
  });

  it("isn't counted, filtered by or suggested either", async () => {
    const list = async (as: string, finding: string) => (await ask("inventory/assets/index.get", { as, query: { customer: aster, finding } })).total as number;
    expect(await list("lead", "any")).toBe(1);
    expect(await list("lead", "critical")).toBe(1);
    for (const f of ["any", "open", "critical"]) expect(await list("reader", f), f).toBe(0);
    // Without one is all of them, and not all but this one.
    expect(await list("reader", "none")).toBe((await ask("inventory/assets/index.get", { as: "reader", query: { customer: aster } })).total);
    expect(await list("lead", "none")).toBe((await list("reader", "none")) - 1);
    const waiting = async (as: string) => (await ask("inventory/review/index.get", { as, query: { customer: aster } })).all as number;
    expect([(await waiting("lead")) > 0, await waiting("reader")]).toEqual([true, 0]);
  });

  it("can't be linked, unlinked or given a screenshot by who may not open it", async () => {
    const image = there(await db.InventoryImage.where({ assetId: portal }).first()).id;
    const link = there(await db.InventoryFinding.where({ findingId }).first()).id;
    for (const call of [
      () => ask("findings/[id]/assets/index.get", { as: "reader", id: findingId }),
      () => ask("findings/[id]/assets/index.post", { as: "reader", id: findingId, body: { assetId: portal } }),
      () => ask("findings/[id]/assets/[link].delete", { as: "reader", id: findingId, params: { link } }),
      () => ask("findings/[id]/inventory/index.get", { as: "reader", id: findingId }),
      () => ask("inventory/images/[id]/share.post", { as: "reader", id: image, body: { findingId, checked: true } }),
    ]) await expect(call()).rejects.toMatchObject({ statusCode: 404 });
  });

  it("isn't on the home page", async () => {
    const text = JSON.stringify(await ask("home.get", { as: "reader", query: { widgets: WIDGET_IDS.join() } }));
    for (const trace of traces) expect(text, trace).not.toContain(trace);
  });
});
