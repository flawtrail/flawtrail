import { Writable } from "node:stream";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { assetSchema, hostPort, parseIp, targetNames, typePolicy, usualRules, webAddresses, type AssetReport, type ExportFormat } from "@flawtrail/core/inventory";
import { readInventoryFile } from "@flawtrail/core/inventory/formats";
import { closeDb, json, sql, there } from "@flawtrail/db";
import { addInventoryDefaults, inventoryPolicy, savePolicy, sourceFor, takeIn } from "@flawtrail/db/inventory";
import { testDatabase } from "../../worker/test/database";

// Assets as files: who gets them, what is in them and what never is, and that ours comes back as it was. Over the endpoints,
// against a real PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_web_inv_export_test");
const { ask, emptied, told } = await import("./endpoints");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
vi.stubGlobal("askedForByPerson", () => {});
vi.stubGlobal("throttle", async () => {});
vi.stubGlobal("setResponseHeaders", (e: { headers: object }, headers: object) => Object.assign(e.headers, headers));

const PORTAL = "10.42.16.24";
const SIX = "2001:db8::24";
const SHA = "ab".repeat(32);
const SEEN = "2026-12-01T08:00:00.000Z";

describe("a line of a target list", () => {
  it("has the address the way the tools take it", () => {
    expect([hostPort(PORTAL, 443), hostPort(SIX, 443)]).toEqual(["10.42.16.24:443", "[2001:db8::24]:443"]);
    const web = (port: number, name: string, tls = false, hosts: string[] = []) => webAddresses(SIX, { port, name, tls, hosts });
    expect(web(80, "http")).toEqual(["http://[2001:db8::24]"]);
    expect(web(443, "https")).toEqual(["https://[2001:db8::24]"]);
    expect(web(8443, "http", true)).toEqual(["https://[2001:db8::24]:8443"]);
    expect(web(443, "ssl/http")).toEqual(["https://[2001:db8::24]"]);
    expect(web(443, "http")).toEqual(["http://[2001:db8::24]:443"]);
    // Under each name that answered. A name that nobody can look up is none.
    expect(web(443, "https", true, ["portal.aster.example", "", "*.aster.example", "PORTAL.aster.example"])).toEqual(["https://portal.aster.example", "https://[2001:db8::24]"]);
    expect(targetNames(["Portal.aster.example", "portal.aster.example", "*.aster.example", "not a name", ""])).toEqual(["portal.aster.example"]);
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("exporting assets", () => {
  let aster: string;

  const give = async (assets: AssetReport[], customerId: string | null = aster) => takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap", { ...usualRules("import"), exposure: "auto" }), customerId, assets });
  const asset = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());
  /** What the browser gets: the file and what was said of it. */
  async function download(path: string, asking: { as: string; body?: unknown; query?: Record<string, unknown> }) {
    const parts: string[] = [];
    const res = new Writable({ write: (part, _, done) => (parts.push(String(part)), done()) });
    const headers: Record<string, string> = {};
    await ask(path, { ...asking, headers, node: { res } } as never);
    return { text: parts.join(""), parts: parts.length, headers, name: /filename="([^"]+)"/.exec(headers["content-disposition"]!)![1] };
  }
  const all = (format: ExportFormat, filters: object = {}, as = "ada", customer = aster) => download("inventory/export/index.get", { as, query: { customer, format, ...filters } });
  const some = (format: ExportFormat, keys: string[], as = "ada") => Promise.all(keys.map(asset)).then((found) => download("inventory/export/index.post", { as, body: { ids: found.map((a) => a.id), format } }));
  const lines = (text: string) => text.split("\n").filter(Boolean);
  /** Simple, because no cell here has a line of its own in it. */
  const rows = (text: string) => {
    const [head, ...rest] = text.replace(/^\uFEFF/, "").split("\r\n").filter(Boolean).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1]!.replace(/^"|"$/g, "").replaceAll('""', '"')));
    return rest.map((r) => Object.fromEntries(head!.map((name, i) => [name, r[i]!]).filter(([name]) => name)));
  };

  beforeEach(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("team", ["systems.view_all", "inventory.view", "inventory.view_all", "inventory.export"]);
    await role("reader", ["systems.view_all", "inventory.view", "inventory.view_all", "inventory.edit"]);
    await role("part", ["inventory.view", "inventory.export"]);
    await role("customer", ["systems.view_all", "inventory.view", "inventory.view_all", "inventory.export"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    for (const [id, roleId] of [["ada", "team"], ["rita", "reader"], ["part", "part"]] as const) await db.User.create({ id, email: `${id}@fjord.example`, name: id, roleId });
    await db.User.create({ id: "liv", email: "liv@aster.example", name: "Liv Berg", roleId: "customer", customerId: aster });
    await db.Group.create({ id: "ops", name: "Operations" });
    await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster, owners: (o) => o.create([{ userId: "part" }]) });
    await db.System.create({ key: "PAYROLL", name: "Payroll", customerId: aster });
    const field = (key: string, type: string, more: object = {}) => db.FieldDefinition.create({ entity: "asset", key, label: `The ${key}`, type, order: 50, preset: json(null), rules: json({}), ...more });
    await field("rack", "text", { shared: true });
    await field("secret", "text");
    await field("contacts", "person", { multiple: true });
    await field("depends", "asset", { multiple: true });
    // A field can only point at an asset that is there.
    await give([{ type: "ip", value: "10.42.16.99", observedAt: SEEN, system: "PAYROLL", exposure: [{ level: "internal", observedAt: SEEN }] }]);
    await give([
      {
        type: "ip", value: PORTAL, name: "Portal server", observedAt: SEEN, hostname: "portal-01.aster.example", names: ["www.aster.example", "web24"], system: "PORTAL", environment: "Production", owner: { person: "Liv Berg" }, team: { group: "Operations" }, os: "Debian 13", tags: ["PCI", "Web"],
        hosting: { provider: "aws", region: "eu-north-1", asn: 64500, asnName: "Example net", country: "NO" },
        exposure: [{ level: "exposed", how: "direct", via: "portal.aster.example", note: "Seen from outside", port: 443, observedAt: SEEN }],
        fields: { rack: "B12", secret: "only for us", contacts: [{ person: "Liv Berg" }, "Somebody else"], depends: ["10.42.16.99"] },
        services: [
          { port: 443, name: "https", product: "nginx", version: "1.26", tls: true, protocols: ["TLS 1.3"], banner: "Server: nginx", observedAt: SEEN, certificate: { sha256: SHA, subject: "CN=portal.aster.example", issuer: "CN=Example CA", names: ["portal.aster.example"], notBefore: "2026-10-01T00:00:00.000Z", notAfter: "2027-10-01T00:00:00.000Z" }, software: [{ vendor: "f5", product: "nginx", version: "1.26" }], endpoints: [{ host: "portal.aster.example", path: "/", observedAt: SEEN, responses: [{ status: 200, title: "Portal" }], technologies: ["Nginx"] }] },
          { port: 22, name: "ssh", observedAt: SEEN },
          { port: 161, transport: "udp", name: "snmp", observedAt: SEEN },
          { port: 8080, name: "http-proxy", state: "closed", observedAt: SEEN },
        ],
      },
      { type: "ip", value: SIX, observedAt: SEEN, services: [{ port: 80, name: "http", observedAt: SEEN }, { port: 5432, name: "postgresql", observedAt: SEEN }] },
      { type: "network", value: "10.42.16.0/24", name: "Servers" },
      { type: "domain", value: "portal.aster.example", observedAt: SEEN, dns: [{ type: "A", value: PORTAL, ttl: 300, observedAt: SEEN }], relations: [{ kind: "resolves_to", to: { type: "ip", value: PORTAL }, observedAt: SEEN }] },
      { type: "domain", value: "*.aster.example", observedAt: SEEN },
      { type: "application", value: "Customer portal", observedAt: SEEN },
    ]);
  });
  afterAll(async () => closeDb());

  it("is for those who may, and only of what they see", async () => {
    const { id } = await asset(PORTAL);
    const everything = [
      ["inventory/export/index.get", { query: { customer: aster, format: "csv" } }],
      ["inventory/export/count.get", { query: { customer: aster, format: "csv" } }],
      ["inventory/export/index.post", { body: { ids: [id], format: "json" } }],
      ["inventory/assets/[id]/json.get", { id }],
    ] as const;
    for (const [path, more] of everything) await expect(ask(path, { as: "rita", ...more }), path).rejects.toMatchObject({ statusCode: 403 });
    expect(told).not.toHaveBeenCalled();
    expect((await ask("inventory/index.get", { as: "rita", query: { customer: aster } })).may.export).toBe(false);
    expect((await ask("inventory/index.get", { as: "ada", query: { customer: aster } })).may.export).toBe(true);

    // Somebody with one system gets what belongs to that, however they ask.
    expect(rows((await all("csv", {}, "part")).text).map((r) => r.Value)).toEqual([PORTAL]);
    const hidden = (await asset("10.42.16.99")).id;
    await expect(ask("inventory/export/index.post", { as: "part", body: { ids: [hidden], format: "csv" } })).rejects.toMatchObject({ statusCode: 404 });
    await expect(ask("inventory/assets/[id]/json.get", { as: "part", id: hidden })).rejects.toMatchObject({ statusCode: 404 });
    expect(rows((await download("inventory/export/index.post", { as: "part", body: { ids: [id, hidden], format: "csv" } })).text)).toHaveLength(1);
    // Not even its name, where something they see points at it.
    expect((await some("json", [PORTAL], "part")).text).not.toContain("10.42.16.99");
    expect((await some("json", [PORTAL])).text).toContain("10.42.16.99");

    const orbit = await db.Customer.create({ key: "ORBIT", name: "Orbit AS" });
    await give([{ type: "ip", value: PORTAL }], orbit.id);
    await expect(all("csv", {}, "liv", orbit.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(all("csv", {}, "liv", "own")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("leaves out what a customer's people don't see on the page", async () => {
    const [ours, theirs] = [(await some("json", [PORTAL])).text, (await some("json", [PORTAL], "liv")).text];
    for (const secret of ["only for us", "Seen from outside", "Server: nginx", "web24"]) {
      expect(ours, secret).toContain(secret);
      expect(theirs, secret).not.toContain(secret);
    }
    expect(theirs).toContain("B12");
    const [row] = rows((await some("csv", [PORTAL], "liv")).text);
    expect(Object.keys(row!)).toContain("The rack");
    expect(Object.keys(row!)).not.toContain("The secret");

    const policy = await inventoryPolicy(db, null);
    await savePolicy(db, { customerId: null, set: { "types.service": { ...typePolicy(policy, "service"), shown: false } }, reset: [] });
    expect((await some("json", [PORTAL])).text).not.toContain("nginx");
    expect(rows((await some("csv", [PORTAL])).text)[0]!.Ports).toBe("");
    await expect(some("ports", [PORTAL])).rejects.toMatchObject({ statusCode: 404 });
  });

  it("is a table that a spreadsheet opens and never runs", async () => {
    await db.InventoryAsset.where({ customerId: aster, key: PORTAL }).updateFirst({ os: '=1+1&"x"', tags: ["PCI", "@sum"] });
    const { text, headers, name } = await all("csv", { kind: "hosts" });
    expect(name).toMatch(/^aster-assets-\d{4}-\d\d-\d\d\.csv$/);
    expect(headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(text.startsWith("\uFEFFType,Value,")).toBe(true);
    const found = rows(text);
    expect(found.map((r) => r.Value)).toEqual([PORTAL, "10.42.16.99", SIX]);
    expect(found[0]).toMatchObject({
      Type: "ip", Name: "Portal server", Hostname: "portal-01.aster.example", Exposure: "exposed", Environment: "Production", System: "Customer portal", Owner: "Liv Berg", Team: "Operations", Ports: "22/tcp, 161/udp, 443/tcp",
      Region: "eu-north-1", ASN: "64500", Status: "active", "Last seen": "2026-12-01T08:00:00Z", "The rack": "B12", "The contacts": "Liv Berg; Somebody else", "The depends": "10.42.16.99", OS: `'=1+1&"x"`,
    });
    expect(found[0]!.Tags).toBe("PCI; @sum");

    const services = rows((await all("services")).text);
    expect(services.map((r) => `${r.Value} ${r.Port}/${r.Transport}`)).toEqual([`${PORTAL} 22/tcp`, `${PORTAL} 161/udp`, `${PORTAL} 443/tcp`, `${SIX} 80/tcp`, `${SIX} 5432/tcp`]);
    expect(services[2]).toMatchObject({ Service: "https", Product: "nginx", Version: "1.26", TLS: "yes", "Web addresses": "https://portal.aster.example", Owner: "Liv Berg", Exposure: "exposed" });
  });

  it("has a list for each tool, with what has nothing in it counted", async () => {
    const list = async (format: ExportFormat, filters = {}) => {
      const { text, headers } = await all(format, filters);
      const { count, left } = await ask("inventory/export/count.get", { as: "ada", query: { customer: aster, format, ...filters } });
      expect(headers["x-left-out"]).toBe(String(left));
      return { lines: lines(text), count, left };
    };
    expect(await list("addresses")).toEqual({ lines: [PORTAL, "10.42.16.99", SIX], count: 3, left: 6 });
    expect(await list("ports", { kind: "hosts" })).toEqual({ lines: [`${PORTAL}:22`, `${PORTAL}:443`, `[${SIX}]:80`, `[${SIX}]:5432`], count: 2, left: 1 });
    expect(await list("web", { kind: "hosts" })).toEqual({ lines: ["https://portal.aster.example", `http://[${SIX}]`], count: 2, left: 1 });
    // The domains lead to the address, so each is there twice: once is enough. The wildcard is no name that leads anywhere.
    const names = await list("names");
    expect(names.lines.toSorted()).toEqual(["portal-01.aster.example", "portal.aster.example", "web24", "www.aster.example"]);
    expect((await list("addresses", { exposure: "internal" })).lines).toEqual(["10.42.16.99"]);
    for (const [format, says] of [["ports", "open TCP port"], ["web", "website"], ["services", "open port"], ["names", "host name"]] as const) await expect(some(format, ["10.42.16.99"]), format).rejects.toMatchObject({ statusCode: 404, message: expect.stringContaining(says) });
    await expect(all("csv", { q: "10.99" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("comes back as it was when our own format is imported again", async () => {
    // More than the format has room for in one asset, and names that came from two sources.
    await give([{ type: "domain", value: "many.aster.example", observedAt: SEEN, dns: Array.from({ length: 400 }, (_, i) => ({ type: "TXT", value: `a ${i}`, observedAt: SEEN })) }]);
    await give([{ type: "domain", value: "many.aster.example", observedAt: SEEN, dns: Array.from({ length: 300 }, (_, i) => ({ type: "TXT", value: `b ${i}`, observedAt: SEEN })) }]);
    const first = await all("json");
    const file = JSON.parse(first.text) as { format: string; customer: string; assets: AssetReport[] };
    expect(file).toMatchObject({ format: "flawtrail.inventory/1", customer: "ASTER" });
    for (const a of file.assets) expect(assetSchema.safeParse(a).error, a.value).toBeUndefined();
    const portal = file.assets.find((a) => a.value === PORTAL)!;
    expect(portal).toMatchObject({ name: "Portal server", system: "PORTAL", owner: { person: "Liv Berg" }, team: { group: "Operations" }, tags: ["PCI", "Web"], fields: { rack: "B12", secret: "only for us", contacts: [{ person: "Liv Berg" }, "Somebody else"], depends: ["10.42.16.99"] } });
    expect(portal.services!.find((s) => s.port === 443)).toMatchObject({ certificate: { sha256: SHA }, endpoints: [{ host: "portal.aster.example", responses: [{ status: 200, title: "Portal" }] }] });

    await db.InventorySpace.where({ customerId: aster }).deleteAndCount();
    expect(await db.InventoryAsset.where({ customerId: aster }).select("id").all()).toEqual([]);
    const read = await readInventoryFile([Buffer.from(first.text)]);
    const again: AssetReport[] = [];
    for await (const a of read.assets) again.push(a);
    expect(again).toHaveLength(file.assets.length);
    await give(again);
    // The asset that a field points at came after this one, so it is known the second time.
    await give(again);
    const second = JSON.parse((await all("json")).text) as typeof file;
    expect(second.assets).toEqual(file.assets);
  });

  it("is written down, with what was taken and how much", async () => {
    await all("ports", { kind: "hosts", q: PORTAL });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ actor: expect.objectContaining({ id: "ada" }), action: "exported_asset", entityType: "inventory", entityId: (await asset(PORTAL)).id, metadata: { name: PORTAL, customer: "Aster AS", format: "ports" } }));
    await all("ports", { kind: "hosts" });
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ action: "exported_assets", entityId: null, metadata: { name: "Aster AS", format: "ports", count: 2, leftOut: 1, filters: "kind: hosts" } }));
    const both = await some("json", [PORTAL, SIX]);
    expect(both.name).toMatch(/^aster-assets-/);
    expect(told.mock.lastCall![0]).toMatchObject({ action: "exported_assets", metadata: { count: 2, assets: expect.arrayContaining([PORTAL, SIX]) } });
    expect((await some("csv", [SIX])).name).toBe("2001-db8-24.csv");
    expect(told).toHaveBeenCalledTimes(4);
    // Counting takes nothing along, and neither does looking at it.
    await ask("inventory/export/count.get", { as: "ada", query: { customer: aster, format: "csv" } });
    const { json: shown } = await ask("inventory/assets/[id]/json.get", { as: "ada", id: (await asset(PORTAL)).id });
    expect(told).toHaveBeenCalledTimes(4);
    const { run: _, ...one } = JSON.parse(shown);
    expect(one).toEqual({ format: "flawtrail.inventory/1", customer: "ASTER", assets: [expect.objectContaining({ value: PORTAL })] });
  });

  it("gives thousands a part at a time, each once, also when somebody stops it", async () => {
    const { spaceId } = await asset(PORTAL);
    const many = Array.from({ length: 25_000 }, (_, i) => parseIp(`10.43.${i >> 8}.${i & 255}`)!);
    await db.run(sql`INSERT INTO "InventoryAsset" (id, "spaceId", "customerId", type, key, name, "ipKey", "ipLast", "firstSeenAt", "lastSeenAt", "updatedAt")
      SELECT 'many' || at, ${spaceId}, ${aster}, 'ip', address, address, place, place, now(), now(), now() FROM unnest(${many.map((m) => m.text)}::text[], ${many.map((m) => m.key)}::text[]) WITH ORDINALITY AS m (address, place, at)`);
    const { text, parts } = await all("addresses");
    expect(parts).toBeGreaterThan(40);
    expect(new Set(lines(text)).size).toBe(25_003);
    expect(lines(text)).toHaveLength(25_003);
    const file = JSON.parse((await all("json", { q: "10.43.0.0/20" })).text) as { assets: unknown[] };
    expect(file.assets).toHaveLength(4096);

    const res: Writable = new Writable({ write: (_, __, done) => (done(), void res.destroy()) });
    await ask("inventory/export/index.get", { as: "ada", query: { customer: aster, format: "csv" }, headers: {}, node: { res } } as never);
    expect(res.destroyed).toBe(true);
  });
});
