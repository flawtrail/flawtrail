import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Permission } from "@flawtrail/core";
import { usualRules, type AssetReport } from "@flawtrail/core/inventory";
import { closeDb, json, there } from "@flawtrail/db";
import { addInventoryDefaults, byHand, mergeAssets, sourceFor, takeIn, type Delivery } from "@flawtrail/db/inventory";
import * as inventory from "../app/utils/inventory";
import { testDatabase } from "../../worker/test/database";

// The filters of the asset inventory: each finds what it says, those that go together mean one and the same service, what one
// writes is the same as what one chooses, and nobody learns from a filter what they can't see. Against a real PostgreSQL in a
// database of its own; the part with the page's own words needs none.

await testDatabase("_web_inv_search_test");
const { ask, emptied } = await import("./endpoints");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const [WEB, API, DB, MAIL, AWS, GHOST] = ["10.42.16.24", "10.42.16.25", "10.42.17.5", "10.42.18.9", "203.0.113.7", "10.42.99.7"];

describe.skipIf(!process.env.TEST_DATABASE_URL)("the filters of a list", () => {
  let aster: string;
  let portal: string;
  let nmap: string;
  const ids: Record<string, string> = {};
  const keys = async (query: object, as = "lead"): Promise<string[]> => (await ask("inventory/assets/index.get", { as, query: { customer: aster, kind: "hosts", ...query } })).items.map((a: { key: string }) => a.key).sort();
  /** The same as a filter and as words, which have to agree. */
  async function finds(filter: Record<string, string>, written: string, what: string[], as = "lead") {
    expect(await keys(filter, as), JSON.stringify(filter)).toEqual([...what].sort());
    expect(await keys({ q: written }, as), written).toEqual([...what].sort());
  }
  const values = async (of: string, query: object = {}, as = "lead"): Promise<[string, number][]> => (await ask("inventory/facets.get", { as, query: { customer: aster, kind: "hosts", of, ...query } })).items.map((v: { label: string; value: string; count: number }) => [v.label || v.value, v.count]);

  beforeAll(async () => {
    await emptied();
    await addInventoryDefaults(db);
    const role = (id: string, permissions: Permission[]) => db.Role.create({ id, key: id, name: id, permissions });
    await role("lead", ["engagements.view_all", "engagements.manage", "findings.write", "systems.view_all", "inventory.view_all", "inventory.edit", "inventory.review", "inventory.manage"]);
    // Sees all of the inventory, and no engagement.
    await role("reader", ["inventory.view_all"]);
    aster = (await db.Customer.create({ key: "ASTER", name: "Aster AS" })).id;
    await db.Group.create({ id: "platform", name: "Platform" });
    for (const id of ["lead", "reader"]) await db.User.create({ id, email: `${id}@fjord.example`, name: id === "lead" ? "Kari Nordmann" : "Per Reader", roleId: id });
    await db.User.create({ id: "contact", email: "contact@aster.example", name: "Liv Contact", roleId: "reader", customerId: aster });
    portal = (await db.System.create({ key: "PORTAL", name: "Customer portal", customerId: aster })).id;
    await db.System.create({ key: "PORTAL2", name: "Customer portal, old", customerId: aster });

    const from = async (key: string, name: string) => sourceFor(db, "import", key, name, { ...usualRules("import"), exposure: "auto" });
    const give = async (assets: AssetReport[], more: Partial<Delivery> = {}) => takeIn(db, { source: await from("import:nmap", "Nmap"), customerId: aster, assets, ...more });
    await give([
      { type: "ip", value: WEB, hostname: "web-01", environment: "Production", system: "PORTAL", owner: { group: "Platform" }, tags: ["PCI", "Edge"], os: "Debian 13", services: [{ port: 443, name: "https", software: [{ product: "nginx", version: "1.28.0" }, { product: "PHP", version: "8.3.1" }] }, { port: 8443, name: "https", software: [{ product: "Jetty" }] }] },
      { type: "ip", value: API, hostname: "api-01", environment: "Test", owner: { person: "Kari Nordmann" }, tags: ["Edge"], os: "Ubuntu 24.04", services: [{ port: 8443, name: "https", software: [{ product: "nginx", version: "1.26.3" }] }, { port: 53, transport: "udp", name: "domain" }] },
      { type: "ip", value: DB, hostname: "db-01", tags: ["PCI"], services: [{ port: 5432, name: "postgresql", software: [{ product: "PostgreSQL", version: "18.1" }] }] },
      { type: "ip", value: MAIL, hostname: "mail.aster.example" },
      { type: "ip", value: AWS, hosting: { provider: "aws", region: "eu-north-1", country: "SE", asn: 16_509, asnName: "AMAZON-02" }, services: [{ port: 22, name: "ssh" }] },
    ] as AssetReport[]);
    await takeIn(db, { source: await from("import:csv", "Old register"), customerId: aster, assets: [{ type: "ip", value: GHOST, hostname: "!odd" }, { type: "ip", value: DB }] });
    nmap = there(await db.InventorySource.first({ key: "import:nmap" })).id;
    for (const a of await db.InventoryAsset.select("id", "key").all()) ids[a.key] = a.id;
    // Seen long ago, and first seen long ago.
    await db.InventoryAsset.where({ id: ids[MAIL] }).updateAndCount({ lastSeenAt: ago(40), firstSeenAt: ago(400) });
    await db.InventoryChange.where({ assetId: ids[MAIL] }).updateAndCount({ at: ago(400) });

    const theme = await db.Theme.create({ name: "Plain", draft: json({}) });
    const e = await db.Engagement.create({ code: "AST-1", title: "Customer portal", type: "web_app", status: "active", customerId: aster, themeId: theme.id, createdById: "lead" });
    const link = async (asset: string, more: object) => {
      const f = await db.Finding.create({ engagementId: e.id, title: "Password reset link can be used twice", severity: "high", state: "ready", createdById: "lead", ...more });
      await db.InventoryFinding.create({ findingId: f.id, assetId: ids[asset]!, key: `${f.id}:${ids[asset]}:`, createdById: "lead" } as never);
    };
    // One that is still being written, one that was fixed, and one that was no finding after all.
    await link(WEB, {});
    await link(API, { severity: "critical", status: "resolved", releasedAt: ago(1) });
    await link(DB, { severity: "critical", state: "dismissed" });
  });
  afterAll(() => closeDb());

  it("find a port, a range of ports, a transport and an address without any", async () => {
    await finds({ port: "443" }, "port:443", [WEB]);
    await finds({ port: "8000-8999" }, "port:8000-8999", [WEB, API]);
    await finds({ port: "53/udp" }, "port:53/udp", [API]);
    await finds({ port: "53/tcp" }, "port:53/tcp", []);
    await finds({ port: "none" }, "port:none", [MAIL, GHOST]);
    await finds({ port: "none,22" }, "port:none,22", [MAIL, GHOST, AWS]);
    await finds({ port: "!none" }, "-port:none", [WEB, API, DB, AWS]);
    await finds({ port: "!443" }, "-port:443", [API, DB, MAIL, AWS, GHOST]);
    await finds({ port: "99999" }, "port:99999", []);
    await finds({ port: "none", software: "nginx" }, "port:none software:nginx", []);
  });

  it("mean one and the same service with a port, a name and software", async () => {
    await finds({ software: "nginx" }, "software:nginx", [WEB, API]);
    // nginx is on 443 there, and Jetty on 8443.
    await finds({ port: "8443", software: "nginx" }, "port:8443 software:nginx", [API]);
    await finds({ software: "nginx 1.28" }, 'software:"nginx 1.28"', [WEB]);
    await finds({ software: "!nginx", port: "8443" }, "-software:nginx port:8443", []);
    await finds({ service: "https" }, "service:https", [WEB, API]);
    await finds({ service: "SSH" }, "service:ssh", [AWS]);
    // What the page calls it finds it too.
    await finds({ service: "PostgreSQL" }, "service:postgresql", [DB]);
    // A port that was closed isn't there any more.
    await db.InventoryService.where({ assetId: ids[DB]! }).updateAndCount({ state: "closed" });
    await finds({ software: "PostgreSQL" }, "software:PostgreSQL", []);
    await db.InventoryService.where({ assetId: ids[DB]! }).updateAndCount({ state: "open" });
  });

  it("compare versions as versions, and say apart where nobody knows", async () => {
    await finds({ software: "nginx<1.28" }, "software:nginx<1.28", [API]);
    await finds({ software: "nginx<=1.28" }, "software:nginx<=1.28", [WEB, API]);
    // 1.9 comes before 1.26, and several ranges are one or the other.
    await finds({ software: "nginx>=1.9<1.27,PostgreSQL>=18" }, "software:nginx>=1.9<1.27,PostgreSQL>=18", [API, DB]);
    await finds({ software: "!nginx<1.28" }, "-software:nginx<1.28", [WEB, DB, MAIL, AWS, GHOST]);
    await finds({ software: "nginx<1.28.1", port: "8443" }, "software:nginx<1.28.1 port:8443", [API]);
    // Which Jetty it is, no scanner has said.
    await finds({ software: "Jetty<12" }, "software:Jetty<12", []);
    for (const software of ["Jetty<12?", "Jetty?"]) await finds({ software }, `software:${software}`, [WEB]);
    await finds({ software: "nginx?" }, "software:nginx?", []);
    // What was found beside the server of a service counts too, with a version and without.
    for (const software of ["PHP", "PHP<8.4"]) await finds({ software, port: "443" }, `port:443 software:${software}`, [WEB]);
    await finds({ software: "PHP", port: "8443" }, "port:8443 software:PHP", []);
    await finds({ os: "Ubuntu<24.10" }, "os:Ubuntu<24.10", [API]);
    await finds({ os: "Debian>=13" }, "os:Debian>=13", [WEB]);
    for (const software of ["nginx<", "nginx<new", "<2"]) await finds({ software }, `software:${software}`, []);
    expect(await values("port", { software: "nginx<1.28" })).toEqual([["8443/tcp", 1]]);
  });

  it("find who hosts it, where, and what it runs on", async () => {
    await finds({ hosting: "aws" }, "provider:aws", [AWS]);
    await finds({ hosting: "Amazon" }, "cloud:amazon", [AWS]);
    await finds({ regions: "eu-*" }, "region:eu-*", [AWS]);
    await finds({ country: "se" }, "country:SE", [AWS]);
    await finds({ asn: "AS16509" }, "asn:16509", [AWS]);
    await finds({ asn: "amazon" }, "asn:amazon", [AWS]);
    await finds({ os: "debian" }, "os:debian*", [WEB]);
    await finds({ os: "none" }, "os:none", [DB, MAIL, AWS, GHOST]);
    await finds({ hostname: "web-*" }, "hostname:web-*", [WEB]);
    await finds({ hostname: "none" }, "hostname:none", [AWS]);
    // One that begins with ! itself.
    await finds({ hostname: "%21odd" }, "hostname:%21odd", [GHOST]);
  });

  it("find tags, owners, systems and environments, by their names too", async () => {
    await finds({ tag: "PCI,Edge" }, "tag:PCI,Edge", [WEB]);
    await finds({ tag: "!pci" }, "-tag:pci", [API, MAIL, AWS, GHOST]);
    await finds({ tag: "none" }, "tag:none", [MAIL, AWS, GHOST]);
    await finds({ owner: "group:platform" }, "owner:Platform", [WEB]);
    await finds({ owner: "user:lead" }, "team:nordm", [API]);
    await finds({ owner: "none" }, "owner:none", [DB, MAIL, AWS, GHOST]);
    await finds({ system: portal }, 'system:"Customer portal"', [WEB]);
    await finds({ system: "none" }, "system:none", [API, DB, MAIL, AWS, GHOST]);
    await finds({ environment: "Production,Test" }, "env:production,test", [WEB, API]);
    await finds({ exposure: "!exposed" }, "-exposure:exposed", (await keys({})).filter((k) => k !== AWS));
  });

  it("find open findings, also of a pentest that isn't delivered yet, and only those that somebody sees", async () => {
    await finds({ finding: "open" }, "finding:open", [WEB]);
    await finds({ finding: "high" }, "finding:high", [WEB]);
    await finds({ finding: "critical" }, "finding:critical", []);
    await finds({ finding: "any,critical" }, "finding:any,critical", [API, DB]);
    await finds({ finding: "none" }, "finding:none", [MAIL, AWS, GHOST]);
    await finds({ finding: "!open" }, "-finding:open", [API, DB, MAIL, AWS, GHOST]);
    // Without the engagement there are none, and "none" doesn't leave gaps that tell.
    for (const finding of ["open", "any", "high"]) await finds({ finding }, `finding:${finding}`, [], "reader");
    await finds({ finding: "none" }, "finding:none", await keys({}), "reader");
  });

  it("find a source, but not for people outside the team", async () => {
    await finds({ source: nmap }, "source:nmap", [WEB, API, DB, MAIL, AWS]);
    await finds({ source: "import" }, 'source:"old register",nmap', await keys({}));
    await finds({ source: `!${nmap}` }, "-source:nmap", [GHOST]);
    await finds({ source: nmap }, "source:nmap", [], "contact");
    expect(await values("source")).toEqual([["Nmap", 5], ["Old register", 2]]);
    expect(await values("source", {}, "contact")).toEqual([]);
  });

  it("find by when: seen, new, changed", async () => {
    await finds({ stale: "30" }, "-seen:30d", [MAIL]);
    await finds({ seen: "42" }, "seen:6w", await keys({}));
    await finds({ first: "7" }, "new:1w", [WEB, API, DB, AWS, GHOST]);
    // Something new isn't something that changed.
    await finds({ changed: "1" }, "changed:1d", []);
    await takeIn(db, { source: await sourceFor(db, "import", "import:nmap", "Nmap"), customerId: aster, assets: [{ type: "ip", value: API, services: [{ port: 8080, name: "http" }] }] });
    await finds({ changed: "1" }, "changed:1d", [API]);
  });

  it("find nothing for what nobody can read, and everything for what isn't a filter yet", async () => {
    for (const q of ["exposure:sometimes", "finding:blue", "tag:nobody", "source:nobody", "owner:nobody", "system:nobody", "seen:soon"]) expect(await keys({ q }), q).toEqual([]);
    expect(await keys({ q: "port:" })).toEqual(await keys({}));
    // Words are parts of names and addresses, and all of them have to be there.
    expect(await keys({ q: "10.42.16. web" })).toEqual([WEB]);
    expect(await keys({ q: "10.42.16. -web" })).toEqual([API]);
    expect(await keys({ q: "01" })).toEqual([WEB, API, DB]);
    expect(await keys({ q: "0.113.7" })).toEqual([]);
    // Chosen and written: both.
    expect(await keys({ tag: "PCI", q: "tag:Edge" })).toEqual([WEB]);
    expect(await keys({ port: "443", q: "port:8443" })).toEqual([WEB]);
  });

  it("say how many each value has, within the other filters and not within its own", async () => {
    expect(await values("tag")).toEqual([["Edge", 2], ["PCI", 2]]);
    expect(await values("tag", { tag: "PCI", port: "443" })).toEqual([["Edge", 1], ["PCI", 1]]);
    expect(await values("software")).toEqual([["nginx", 2], ["Jetty", 1], ["PostgreSQL", 1]]);
    // On this port, and not something else on the same address.
    expect(await values("software", { port: "443" })).toEqual([["nginx", 1]]);
    expect(await values("software", { q: "port:443" })).toEqual([["nginx", 1]]);
    expect(await values("port", { software: "nginx" })).toEqual([["443/tcp", 1], ["8443/tcp", 1]]);
    expect(await values("owner")).toEqual([["Kari Nordmann", 1], ["Platform", 1]]);
    expect(await values("system")).toEqual([["Customer portal", 1]]);
    expect(await values("port", { like: "84" })).toEqual([["8443/tcp", 2]]);
    expect(await ask("inventory/facets.get", { as: "lead", query: { customer: aster, of: "port", most: 2 } })).toMatchObject({ more: true, items: [{ value: "8443/tcp" }, {}] });
    await expect(ask("inventory/facets.get", { as: "lead", query: { customer: aster, of: "password" } })).rejects.toThrow();
  });

  it("suggest filters for a word, and none for what somebody can't see", async () => {
    const suggest = async (like: string, as = "lead", query: object = {}) => (await ask("inventory/suggest.get", { as, query: { customer: aster, kind: "hosts", like, ...query } })).items.map((v: { filter: string; label: string; count: number }) => [v.filter, v.label, v.count]);
    expect(await suggest("ngi")).toEqual([["software", "nginx", 2]]);
    expect(await suggest("plat")).toEqual([["owner", "Platform", 1]]);
    expect(await suggest("portal")).toEqual([["system", "Customer portal", 1]]);
    expect(await suggest("portal", "reader")).toEqual([]);
    expect(await suggest("plat", "contact")).toEqual([]);
    expect(await suggest("100%")).toEqual([]);
  });

  it("say what the chosen ones are called, and no name that somebody can't see", async () => {
    const called = async (query: object, as = "lead") => (await ask("inventory/assets/index.get", { as, query: { customer: aster, kind: "hosts", ...query } })).called;
    expect(await called({ owner: "group:platform,!user:lead", system: portal, source: nmap })).toEqual({ "group:platform": "Platform", "user:lead": "Kari Nordmann", [portal]: "Customer portal", [nmap]: "Nmap" });
    // Per has no asset, and a customer's own people don't learn who we are.
    expect(await called({ owner: "user:reader" })).toEqual({});
    expect(await called({ owner: "user:lead", system: portal, source: nmap }, "contact")).toEqual({});
  });

  it("know where a merged asset came from, until it is undone", async () => {
    const source = there(await db.InventorySource.first({ key: "import:csv" })).id;
    const of = async (key: string) => [...there(await db.InventoryAsset.where({ id: ids[key]! }).first()).sources].sort();
    const before = await of(MAIL);
    const { mergeId } = await mergeAssets(db, ids[MAIL]!, ids[GHOST]!, { byId: "lead", sourceId: (await byHand(db)).id });
    expect(await of(MAIL)).toEqual([...before, source].sort());
    expect(await keys({ source })).toEqual([DB, MAIL].sort());
    await ask("inventory/merges/[id]/undo.post", { as: "lead", id: mergeId });
    expect(await of(MAIL)).toEqual(before);
    expect(await keys({ source })).toEqual([DB, GHOST].sort());
  });
});

describe("the filters on the page", () => {
  for (const [name, value] of Object.entries(inventory)) vi.stubGlobal(name, value);
  vi.stubGlobal("$t", (key: string, v?: Record<string, unknown>) => (v ? `${key} ${Object.values(v).join(" ")}` : key));
  const all = async (tab: inventory.ListTab = "hosts", inside = true) => {
    const { listFilters } = await import("../app/utils/inventory-filters");
    return listFilters(tab, { fields: [{ key: "rack", label: "Rack", type: "text", filterable: true }, { key: "note", label: "Note", type: "text", filterable: false }], owner: true, environment: true, inside });
  };
  const page = () => import("../app/utils/inventory-filters");

  it("become chips when somebody presses Enter, and the words stay in the search", async () => {
    const { filtersIn } = await page();
    const filters = await all();
    expect(filtersIn({}, 'port:443 -tag:"PCI DSS",Test software:nginx web -old', filters)).toEqual({ port: "443", tag: "!PCI DSS,!Test", software: "nginx", q: "web -old" });
    // Added to those that are there, and each once.
    expect(filtersIn({ port: "443", tag: "Edge" }, "port:443,22 tag:PCI", filters)).toEqual({ port: "443,22", tag: "Edge,PCI", q: undefined });
    expect(filtersIn({}, "-seen:2w new:1m rack:A3", filters)).toEqual({ stale: "14", first: "30", fields: '{"rack":["A3"]}', q: undefined });
    // A comma in a value.
    expect(filtersIn({}, 'owner:"Nordmann, Ola"', filters)).toEqual({ owner: "Nordmann%2C Ola", q: undefined });
    // One that this list has no chip for stays as it was written, and an IPv6 address is no filter.
    expect(filtersIn({}, "port:443 fd00:1::5", await all("domains"))).toEqual({ q: "fd00:1::5 port:443" });
    expect(filtersIn({}, "source:nmap note:x", await all("hosts", false))).toEqual({ q: "note:x source:nmap" });
  });

  it("know which one somebody is writing", async () => {
    const { filterBegun, writing } = await page();
    const filters = await all();
    const at = (text: string) => { const b = filterBegun(writing(text).word, filters); return b && [b.filter.key, b.not, b.like]; };
    expect(at("web port:44")).toEqual(["port", false, "44"]);
    expect(at('-tag:"PCI D')).toEqual(["tag", true, "PCI D"]);
    expect(at("tag:PCI,Ed")).toEqual(["tag", false, "Ed"]);
    expect(at("-seen:3")).toEqual(["stale", false, "3"]);
    expect(at("rack:")).toEqual(["field:rack", false, ""]);
    for (const text of ["web", "fd00:1", "port:443 ", "note:x"]) expect(at(text), text).toBeNull();
    expect(writing("web port:44")).toEqual({ before: "web ", word: "port:44" });
  });

  it("have names for what is chosen", async () => {
    const { chosenIn, choose, valueText } = await page();
    const filters = await all();
    const text = (key: string, value: string, called = {}) => valueText(filters.find((f) => f.key === key)!, value, called);
    expect(text("owner", "!user:u1", { "user:u1": "Kari" })).toBe("Kari");
    expect(text("owner", "name:Ola")).toBe("Ola");
    expect(text("hosting", "aws")).toBe("Amazon AWS");
    expect(text("asn", "16509")).toBe("AS16509");
    expect(text("tag", "%21odd")).toBe("!odd");
    expect(text("stale", "14")).toBe("inventory.filter.day 14");
    expect(chosenIn({ fields: '{"rack":["A3",true]}' }, "field:rack")).toEqual(["A3", "true"]);
    expect(choose({ fields: '{"rack":["A3"],"managed":["true"]}' }, "field:rack", [])).toEqual({ fields: '{"managed":["true"]}' });
    expect(choose({}, "tag", ["a,b", "!c"])).toEqual({ tag: "a%2Cb,!c" });
  });
});

describe("a change in words", () => {
  const said = (kind: string, what: string, before: unknown, after: unknown) => inventory.changeText({ kind, what, label: "", before, after });
  vi.stubGlobal("formatList", (words: string[]) => words.join(" + "));

  it("names the first ports of something new", () => {
    expect(said("created", "", null, null)).toBe("inventory.changes.created");
    expect(said("created", "", null, { name: "10.42.16.24", ports: ["22/tcp", "443/tcp"], more: 0 })).toBe("inventory.changes.createdOpen 22/tcp + 443/tcp");
    const ten = Array.from({ length: 10 }, (_, i) => `${i + 1}/tcp`);
    expect(said("created", "", null, { ports: ten, more: 3 })).toBe("inventory.changes.createdOpenMore 1/tcp, 2/tcp, 3/tcp, 4/tcp, 5/tcp 8");
  });
  it("leaves out a service's name when only its software is another", () => {
    const at = (name: string, product = "", version = "") => ({ state: "open", name, product, version });
    expect(said("service", "443/tcp", at("https", "nginx", "1.26"), at("https", "nginx", "1.28"))).toBe("inventory.changes.serviceChanged 443/tcp nginx 1.26 nginx 1.28");
    expect(said("service", "443/tcp", at("http", "nginx", "1.26"), at("https", "nginx", "1.28"))).toBe("inventory.changes.serviceChanged 443/tcp HTTP, nginx 1.26 HTTPS, nginx 1.28");
    // It would leave nothing on one side.
    expect(said("service", "443/tcp", at("https"), at("https", "nginx", "1.28"))).toBe("inventory.changes.serviceChanged 443/tcp HTTPS HTTPS, nginx 1.28");
  });
});
