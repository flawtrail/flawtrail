import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closeSandboxes, testPlugin, type FakeRequest, type TestOptions } from "@flawtrail/plugin-kit/testing";
import type { Overview } from "../src/server.ts";
import { read } from "../src/netbox.ts";

const folder = fileURLToPath(new URL("..", import.meta.url));
afterAll(closeSandboxes);
const site = "https://inventory.example:9443/netbox";
const customers = [{ id: "aster", name: "Aster" }, { id: "orbit", name: "Orbit" }];
const tenant = { id: 11, name: "Aster AS" };
const device = { id: 42, name: "host-1", tenant, site: { name: "London" }, custom_fields: { cost: 25, secret: "never" } };
const vm = { id: 3, name: "payment-api", tenant, device: { id: 42 } };
const ip = { id: 4, address: "10.0.0.1/24", tenant, assigned_object: { virtual_machine: { id: 3 } } };
const service = { id: 5, name: "HTTPS", parent_object_type: "virtualization.virtualmachine", parent_object_id: 3, port_mappings: ["tcp/443"] };
function fixture() {
  const data: Record<string, object[]> = {
    "tenancy/tenants": [tenant, { id: 22, name: "Orbit AS" }],
    "dcim/devices": [device, { ...device, id: 43, name: "private", tenant: { id: 22 } }],
    "virtualization/virtual-machines": [vm], "ipam/ip-addresses": [ip], "ipam/prefixes": [{ id: 6, tenant, prefix: "10.0.0.0/24" }],
    "ipam/services": [service, { ...service, id: 7, parent_object_id: 33, name: "Other" }],
  };
  const fetch = (r: FakeRequest) => {
    const url = new URL(r.url);
    const start = Number(url.searchParams.get("offset"));
    const rows = data[url.pathname.replace("/netbox/api/", "").slice(0,-1)];
    if (!rows) return { status: 404 };
    return { body: { count: rows.length, next: start + 1 < rows.length ? "https://elsewhere.example/never" : null, results: rows.slice(start, start+1) } };
  };
  return { data, fetch };
}
const create = (options: TestOptions = {}) => testPlugin(folder, {
  settings: { site: site + "/api/" }, secrets: { token: "dummy" }, person: { id: "ada", name: "Ada", managesPlugins: true },
  inventory: { customers, fields: ["site", "custom_cost", "custom_secret"] }, fetch: fixture().fetch, ...options,
});
type Plugin = Awaited<ReturnType<typeof create>>;
const map = (p: Plugin) => p.call("configure", [{ id: 11, customer: "aster" }]);
const sync = async (p: Plugin) => {
  await p.call("start");
  await p.schedule("sync");
  return await p.call("overview") as Overview;
};

describe("NetBox", () => {
  it("counts confirmed dependencies instead of proposed links on partial acceptance", async () => {
    const p = await create({ inventoryReceipt: { linked: 1, review: 1, rejected: 1 } });
    await map(p);
    expect((await sync(p)).results[0]).toMatchObject({ links: 1, review: 1, rejected: 1 });
    expect(p.seen.inventory[0]!.assets.flatMap(asset => asset.relations ?? [])).toHaveLength(3);
  });

  it("shows a rename and a change of ports together", async () => {
    const { changes } = await import("../src/compare.ts");
    const service = { kind: "services" as const, id: 4, key: "services/4", value: "Payments", details: { ports: "tcp/80" } };
    const [diff] = changes([service], [{ ...service, value: "Checkout", details: { ports: "tcp/443" } }]);
    expect(diff?.before).toMatch(/Payments.*tcp\/80/);
    expect(diff?.after).toMatch(/Checkout.*tcp\/443/);
  });

  it("uses authenticated GETs under the configured path, isolates tenants and reports dependencies without claiming a port is open", async () => {
    const p = await create();
    await map(p);
    const o = await sync(p);
    expect(o.results[0]).toMatchObject({ assets: 5, links: 3, drift: 0, changes: 0 });
    expect(p.seen.requests.every(r => r.method === "GET" && r.url.startsWith(site + "/api/") && r.secrets.includes("token"))).toBe(true);
    expect(p.seen.requests.some(r => r.url.includes("offset=1"))).toBe(true);
    expect(p.seen.inventory).toHaveLength(1);
    const { customer, assets } = p.seen.inventory[0]!;
    expect(customer).toBe("aster");
    expect(assets.every(a => a.seen === false && !a.services)).toBe(true);
    expect(assets[0]?.fields).toEqual({ site: "London", custom_cost: "25" });
    expect(assets[1]?.relations).toEqual([{ kind: "runs_on", to: { type: "device", value: "host-1" } }]);
    expect(assets[3]).toMatchObject({ value: "10.0.0.1", relations: [{ kind: "part_of", to: { value: "payment-api" } }] });
    expect(JSON.stringify(assets)).not.toMatch(/private|Other|never/);
  });
  it("does not infer a customer or sync a paused or revoked grant", async () => {
    const p = await create();
    await expect(p.call("start")).rejects.toThrow(/mapping/i);
    expect(p.seen.requests).toHaveLength(0);
    await expect(p.call("configure", [{ id: 11, customer: "wrong" }])).rejects.toThrow(/authorized/);
    await expect(p.call("configure", [{ id: 11, customer: "aster" }, { id: 11, customer: "orbit" }])).rejects.toThrow(/authorized/);
    await map(p);
    p.inventory.state = "paused";
    await expect(p.call("start")).rejects.toThrow(/paused/);
    p.inventory.state = "active";
    await sync(p);
    p.inventory.customers = [customers[1]!];
    expect(await p.call("overview")).toMatchObject({ missing: true, results: [] });
    await p.schedule("sync");
    expect(p.seen.inventory).toHaveLength(1);
  });
  it("keeps the last completed snapshot after a partial failure and never retires a missing record", async () => {
    const { data, fetch } = fixture();
    const p = await create({ fetch, settings: { site, auth: "legacy" } });
    await map(p);
    await sync(p);
    delete data["ipam/services"];
    await expect(sync(p)).rejects.toThrow(/404/);
    expect((await p.call("overview") as Overview).results[0]?.assets).toBe(5);
    data["ipam/services"] = [];
    data["ipam/ip-addresses"] = [{ ...ip, address: "10.0.0.2/24" }];
    const result = (await sync(p)).results[0]!;
    expect(result.samples.map(r => r.issue)).toEqual(["Changed", "Removed"]);
    expect(p.seen.inventory.flatMap(r => r.assets).some(a => a.retired)).toBe(false);
    expect((await sync(p)).results[0]?.changes).toBe(0);
  });
  it("distinguishes unlisted open ports, unavailable declarations and absent evidence", async () => {
    const { createHash } = await import("node:crypto");
    const externalId = createHash("sha256").update(site).digest("hex").slice(0,20) + "/11/addresses/4";
    const p = await create({ serviceStates: [
      { externalId, customer: "aster", port: 22, transport: "tcp", state: "open" },
      { externalId, customer: "aster", port: 443, transport: "tcp", state: "closed" },
      { externalId, customer: "orbit", port: 9000, transport: "tcp", state: "open" },
    ] });
    await map(p);
    const r = (await sync(p)).results[0]!;
    expect(r.drift).toBe(2);
    expect(r.samples.map(d => d.issue)).toEqual(["Undocumented", "Unavailable"]);
  });
  it("restricts service batches to their assigned parents and ignores even malformed data outside the mapping", async () => {
    const { data, fetch } = fixture();
    data["ipam/services"]!.push({ ...service, id: 8, parent_object_id: 88, port_mappings: ["invalid"] });
    const p = await create({ fetch });
    await map(p);
    const result = (await sync(p)).results[0]!;
    expect(result.counts.services).toBe(1);
    const urls = p.seen.requests.filter(r => r.url.includes("ipam/services")).map(r => r.url);
    expect(urls.some(url => url.includes("device_id=42"))).toBe(true);
    expect(urls.some(url => url.includes("virtual_machine_id=3"))).toBe(true);
    expect(urls.some(url => url.includes("device_id=43"))).toBe(false);
  });

  it("continues a paginated sync and can page through changes without repeating the first group", async () => {
    const { data, fetch } = fixture();
    const p = await create({ fetch });
    await map(p);
    await sync(p);
    data["ipam/prefixes"] = Array.from({ length: 47 }, (_, i) => ({ id: i + 6, tenant, prefix: `10.4.${i}.0/24` }));
    const turn = await sync(p);
    expect(turn.running).toBe(true);
    expect(turn.results[0]?.changes).toBe(0);
    await p.schedule("sync");
    const get = (page: number, customer = "aster") => p.call("overview", { section: "changes", customer, page }) as Promise<Overview>;
    const first = (await get(0)).results[0]!;
    const second = (await get(1)).results[0]!;
    expect(first.changes).toBe(47);
    expect(second.samples).toHaveLength(7);
    expect(new Set([...first.samples, ...second.samples].map(r => r.id)).size).toBe(47);
    expect((await get(0, "orbit")).results[0]?.samples).toHaveLength(0);
  });

  it("splits a dense service comparison and pages both groups", async () => {
    const { createHash } = await import("node:crypto");
    const prefix = createHash("sha256").update(site).digest("hex").slice(0, 20) + "/11/";
    const p = await create({ serviceStates: Array.from({ length: 2001 }, (_, i) => ({
      customer: "aster", externalId: prefix + (i % 2 ? "devices/42" : "machines/3"), transport: "tcp", port: i + 5000, state: "open",
    })) });
    await map(p);
    expect((await sync(p)).results[0]?.drift).toBe(2001);
    const last = await p.call("overview", { section: "services", page: 50 }) as Overview;
    expect(last.results[0]?.samples).toHaveLength(1);
  });

  it("publishes asset drift and source changes, resolving only confirmed matches", async () => {
    const { createHash } = await import("node:crypto");
    const externalId = createHash("sha256").update(site).digest("hex").slice(0, 20) + "/11/addresses/4";
    const { data, fetch } = fixture();
    const state = { externalId, customer: "aster", port: 8443, transport: "tcp", state: "open" };
    const p = await create({ fetch, serviceStates: [state] });
    await map(p);
    await sync(p);
    expect(p.seen.comparisons[0]).toMatchObject({ customer: "aster", items: [
      { externalId, key: "tcp/8443", status: "open", kind: "undocumented_port" },
    ] });
    state.state = "filtered";
    await sync(p);
    expect(p.seen.comparisons).toHaveLength(1);
    state.state = "open";
    data["ipam/services"] = [{ ...service, port_mappings: ["tcp/8443"] }];
    await sync(p);
    expect(p.seen.comparisons.at(-1)?.items).toMatchObject([
      { key: "tcp/8443", status: "resolved" }, { key: "record", status: "recorded", kind: "source_changed" },
    ]);
  });

  it("reads legacy service assignments and rejects malformed port declarations", () => {
    expect(read("services", { id: 1, name: "DNS", device, ports: [53], protocol: { value: "udp" } }, 11, [])).toMatchObject({ parent: "devices/42", ports: ["udp/53"] });
    expect(() => read("services", { ...service, port_mappings: ["tcp/0"] }, 11, [])).toThrow(/port mapping/);
  });
});
