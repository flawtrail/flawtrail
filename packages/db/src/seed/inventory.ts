import type { AssetReport, SourceRules } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db } from "../client";
import { addImage, approve, assetFields, byHand, deliver, liveOf, setRedacted, sourceFor, takeIn, targetOf, USUALLY_TAKEN, type NewImage, type Source } from "../inventory";
import { addInventoryDefaults } from "../inventory/policy";
import { addAll, startsWith, there } from "../query";
import { sql } from "../sql";
import { storeAsset } from "../storage";
import { ACCOUNT, ACCOUNT_HIDDEN, PAGES, SIGN_IN, SIGN_IN_BEFORE, STATUS } from "./captures";

// An example of an asset inventory: Aster AS with a large internal network, addresses spread over several cloud
// providers and a few domains; Orbit AS, whose network uses the same addresses; and Havsund Ferries, that has everything
// in the cloud. It all goes in the way anything goes in, as reports of an agent, a scanner, ServiceNow and a person.

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Minutes since the first scan. */
const SPRING = 232 * 24 * 60;
/** What ran there at the time. */
const OLDER: Record<string, string> = { nginx: "1.26", OpenSSH: "9.7", PostgreSQL: "17.4", Envoy: "1.31" };

export interface InventoryExamples {
  /** Known addresses in the internal network of Aster AS. */
  hosts: number;
  adminId: string;
  /** Their ids, by key (org.ts). */
  customers: Record<string, string>;
}

const TEAMS = ["Platform", "Identity", "Core API", "Dev tools", "Retail", "Data", "IT Ops"] as const;
type Team = (typeof TEAMS)[number];

/** The first rows of the list, as somebody would look for them. */
const KNOWN: { ip: string; name: string; team: Team | null; tags: string[]; seen: number; exposed?: string; env?: string }[] = [
  { ip: "10.42.16.24", name: "portal-01", team: "Platform", tags: ["Production"], seen: 2, exposed: "portal.aster.example", env: "Production" },
  { ip: "10.42.16.25", name: "portal-02", team: "Platform", tags: ["Production"], seen: 2, exposed: "portal.aster.example", env: "Production" },
  { ip: "10.42.17.38", name: "login-01", team: "Identity", tags: ["Production"], seen: 3, exposed: "accounts.aster.example", env: "Production" },
  { ip: "10.42.32.56", name: "api-02", team: "Core API", tags: ["Staging"], seen: 5, env: "Staging" },
  { ip: "10.42.18.80", name: "build-01", team: "Dev tools", tags: ["CI"], seen: 7, env: "Development" },
  { ip: "10.42.48.12", name: "files-01", team: null, tags: ["Office"], seen: 9 },
  { ip: "10.42.65.18", name: "shop-01", team: "Retail", tags: ["Production"], seen: 12, exposed: "shop.aster.example", env: "Production" },
  { ip: "10.42.33.47", name: "db-03", team: "Data", tags: ["Production"], seen: 14, env: "Production" },
  { ip: "10.42.17.92", name: "queue-01", team: "Core API", tags: ["Staging"], seen: 16, env: "Staging" },
  { ip: "10.42.64.21", name: "staff-01", team: "IT Ops", tags: ["Office"], seen: 18 },
];
const KINDS: { name: string; team: Team; tag: string; ports: { port: number; name: string; product: string; version: string }[] }[] = [
  { name: "web", team: "Platform", tag: "Production", ports: [{ port: 80, name: "http", product: "nginx", version: "1.28" }, { port: 443, name: "https", product: "nginx", version: "1.28" }] },
  { name: "api", team: "Core API", tag: "Production", ports: [{ port: 443, name: "https", product: "Envoy", version: "1.34" }] },
  { name: "db", team: "Data", tag: "Production", ports: [{ port: 5432, name: "postgresql", product: "PostgreSQL", version: "18.2" }] },
  { name: "ci", team: "Dev tools", tag: "CI", ports: [{ port: 22, name: "ssh", product: "OpenSSH", version: "9.9" }] },
  { name: "till", team: "Retail", tag: "Production", ports: [{ port: 443, name: "https", product: "nginx", version: "1.26" }] },
  { name: "pc", team: "IT Ops", tag: "Office", ports: [{ port: 445, name: "microsoft-ds", product: "Windows SMB", version: "" }] },
  { name: "print", team: "IT Ops", tag: "Office", ports: [{ port: 9100, name: "jetdirect", product: "", version: "" }] },
];

/** What stands where: servers in the data centre, desks in the offices, tills in the shops. Elsewhere there is some of everything. */
const ZONES: Record<number, string[]> = { 1: ["web", "api", "db"], 2: ["api", "ci", "db"], 3: ["pc", "print", "pc"], 4: ["till", "print"] };
const kindAt = (ip: string, i: number) => {
  const zone = ZONES[Number(ip.split(".")[2]) >> 4];
  return zone ? KINDS.find((k) => k.name === zone[i % zone.length])! : KINDS[(i * 3) % KINDS.length]!;
};

/** The addresses that are known, always the same ones, spread over the /24s the way offices and data centres fill them. */
function addresses(hosts: number): string[] {
  const out = new Set(KNOWN.map((k) => k.ip));
  for (let step = 0; out.size < hosts && step < 65_536; step++) {
    // 4,097 and 65,536 have no divisor in common, so this comes by every address once. Some /24s stay empty.
    const n = (step * 4097 + 10_752) % 65_536;
    const [third, last] = [n >> 8, n & 255];
    if (last === 0 || last === 255 || (hosts < 50_000 && third % 5 === 4)) continue;
    out.add(`10.42.${third}.${last}`);
  }
  return [...out].slice(0, hosts);
}

export async function addInventoryExamples(db: Db, o: InventoryExamples): Promise<{ assets: number }> {
  await addInventoryDefaults(db);
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * MINUTE).toISOString();
  const [aster, orbit, havsund] = [o.customers.ASTER!, o.customers.ORBIT!, o.customers.HAVSUND!];
  await addAll(db, "Group", TEAMS.map((name) => ({ name, customerId: aster, description: "" })), { skip: true });
  await addAll(db, "Group", [{ name: "Customer experience", customerId: aster, description: "" }], { skip: true });
  await addAll(db, "FieldDefinition", [{ entity: "asset", key: "technical_contact", label: "Technical contact", type: "person", multiple: true, appliesTo: ["ip", "host", "application"], help: "People responsible for technical questions.", filterable: true, order: 3 }], { skip: true });

  const everybody: Partial<SourceRules> = { customers: ["*"] };
  const trusted: Partial<SourceRules> = { ...everybody, creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" };
  const [person, agent, scanner, serviceNow] = await Promise.all([
    byHand(db),
    sourceFor(db, "agent", "agent:examples", "Recon agent", trusted),
    sourceFor(db, "import", "import:nmap", "Nmap", { ...trusted }),
    sourceFor(db, "plugin", "plugin:servicenow-cmdb", "ServiceNow", { ...trusted, leads: ["support_team", "asset_owner"] }),
  ]);
  let assets = 0;
  const send = async (source: Source, customerId: string, reports: AssetReport[], more: { network?: string; held?: boolean; externalId?: string; fileName?: string } = {}) => {
    const { counts } = more.held ? await takeIn(db, { source, customerId, assets: reports, byId: o.adminId, ...more }) : await deliver(db, { source, customerId, assets: reports, ...more });
    assets += counts.created;
  };

  // ── Aster AS, inside ──
  await send(person, aster, [
    { type: "network", value: "10.42.0.0/16", name: "Internal network", tags: [] },
    { type: "network", value: "10.42.16.0/20", name: "Data centre Oslo" },
    { type: "network", value: "10.42.48.0/20", name: "Offices" },
    { type: "network", value: "10.42.64.0/20", name: "Shops" },
    { type: "network", value: "198.51.100.0/28", name: "Own addresses, Oslo" },
  ], { held: true });
  const known = new Map(KNOWN.map((k) => [k.ip, k]));
  const found = addresses(o.hosts);
  const inside: AssetReport[] = found.map((ip, i) => {
    const k = known.get(ip);
    if (k) return { type: "ip", value: ip, hostname: `${k.name}.aster.internal`, tags: k.tags, observedAt: at(k.seen), services: SERVICES[k.name] ?? [service(443, "https", "nginx", "1.28")] };
    const kind = kindAt(ip, i);
    const unnamed = i % 11 === 3;
    return {
      type: "ip",
      value: ip,
      ...(!unnamed && { hostname: `${kind.name}-${String(100 + i)}.aster.internal` }),
      tags: i % 4 ? [kind.tag] : [],
      observedAt: at(30 + ((i * 37) % 9000)),
      services: kind.ports.map((p) => service(p.port, p.name, p.product, p.version)),
    };
  });
  // Some were seen in the spring too, with what ran on them then.
  const older = inside.slice(0, 23).map((a) => ({ ...a, observedAt: at(SPRING), services: a.services!.map((s, i) => (i ? s : { ...s, version: OLDER[s.product ?? ""] ?? s.version, banner: undefined })) }));
  await send(scanner, aster, older, { externalId: "nmap-aster-spring", fileName: "aster-spring.xml" });
  for (let i = 0; i < inside.length; i += 1000) await send(scanner, aster, inside.slice(i, i + 1000), { externalId: `nmap-aster-${i / 1000 + 1}`, fileName: "aster-internal.xml" });
  // ServiceNow says whose they are; some it doesn't have.
  const owned: AssetReport[] = found.flatMap((ip, i) => {
    const k = known.get(ip);
    const kind = kindAt(ip, i);
    const team = k ? k.team : i % 110 === 5 ? null : kind.team;
    return team ? [{ type: "ip" as const, value: ip, externalId: `CI${String(100_000 + i)}`, team: { group: team }, observedAt: at(60), ...(k?.env && { environment: k.env }), ...(k?.name.startsWith("portal") && { system: "APORTAL" }) }] : [];
  });
  for (let i = 0; i < owned.length; i += 1000) await send(serviceNow, aster, owned.slice(i, i + 1000), { externalId: `sync-aster-${i / 1000 + 1}` });
  await send(agent, aster, KNOWN.filter((k) => k.exposed).map((k) => ({ type: "ip", value: k.ip, observedAt: at(k.seen), exposure: [{ level: "exposed", how: "gateway", via: k.exposed!, port: 443 }] })));
  // Some that only answer inside, because somebody looked from outside.
  await send(agent, aster, found.filter((ip, i) => !known.get(ip)?.exposed && i % 3 !== 1).map((ip) => ({ type: "ip" as const, value: ip, observedAt: at(200), exposure: [{ level: "internal" as const }] })));

  // ── Aster AS, on the internet: spread over providers and countries ──
  const cloud = (value: string, name: string, provider: string, region: string, asn: number, asnName: string, country: string, port = 443): AssetReport => ({
    type: "ip", value, ...(name && { hostname: name }), hosting: { provider, region, asn, asnName, country }, observedAt: at(25), services: [service(port, port === 443 ? "https" : "ssh", port === 443 ? "nginx" : "OpenSSH", port === 443 ? "1.28" : "9.9")],
  });
  const aws = (value: string, name: string, region = "eu-north-1") => cloud(value, name, "aws", region, 16509, "Amazon.com, Inc.", region === "eu-north-1" ? "SE" : region === "eu-west-1" ? "IE" : "US");
  await send(scanner, aster, [
    ...[["203.0.113.14", "portal.aster.example"], ["192.0.2.201", "accounts.aster.example"], ["198.51.100.77", "api.aster.example"], ["203.0.113.180", "status.aster.example"], ["192.0.2.33", "files.aster.example"], ["198.51.100.143", ""], ["203.0.113.92", ""], ["192.0.2.118", "staging.portal.aster.example"], ["198.51.100.211", ""], ["203.0.113.5", ""], ["192.0.2.170", ""], ["198.51.100.99", ""], ["203.0.113.231", ""], ["192.0.2.62", ""]].map(([ip, name]) => aws(ip!, name!)),
    aws("203.0.113.77", "eu.api.aster.example", "eu-west-1"), aws("192.0.2.9", "", "eu-west-1"), aws("198.51.100.180", "", "us-east-1"),
    cloud("203.0.113.40", "shop.aster.example", "cloudflare", "", 13335, "Cloudflare, Inc.", "US"), cloud("203.0.113.41", "www.aster-shop.example", "cloudflare", "", 13335, "Cloudflare, Inc.", "US"),
    cloud("192.0.2.140", "reports.aster.example", "azure", "northeurope", 8075, "Microsoft Corporation", "IE"), cloud("192.0.2.141", "", "azure", "northeurope", 8075, "Microsoft Corporation", "IE"),
    cloud("198.51.100.3", "vpn.aster.example", "", "", 64500, "Aster AS", "NO"), cloud("198.51.100.4", "mail.aster.example", "", "", 64500, "Aster AS", "NO"), cloud("198.51.100.6", "", "", "", 64500, "Aster AS", "NO", 22),
    { type: "ip", value: "203.0.113.250", observedAt: at(1440), services: [service(8080, "http", "Jetty", "12.0")] },
  ], { externalId: "nmap-aster-outside", fileName: "aster-external.xml" });
  const wildcard = { sha256: "3f".repeat(32), subject: "CN=portal.aster.example", issuer: "CN=Example Trust R11, O=Example Trust", names: ["portal.aster.example", "accounts.aster.example"], notBefore: new Date(now - 60 * DAY).toISOString(), notAfter: new Date(now + 30 * DAY).toISOString() };
  const domain = (name: string, ip: string, more: Partial<AssetReport> = {}): AssetReport => ({ type: "domain", value: name, observedAt: at(40), dns: [{ type: "A", value: ip, ttl: 300 }], ...more });
  await send(agent, aster, [
    { type: "domain", value: "aster.example", observedAt: at(40), dns: [{ type: "A", value: "203.0.113.14", ttl: 300 }, { type: "MX", value: "10 mail.aster.example", ttl: 3600 }, { type: "NS", value: "ns1.nordname.example" }, { type: "NS", value: "ns2.nordname.example" }, { type: "TXT", value: "v=spf1 mx -all", ttl: 3600 }] },
    domain("portal.aster.example", "203.0.113.14", { certificates: [wildcard] }), domain("accounts.aster.example", "192.0.2.201", { certificates: [wildcard] }), domain("api.aster.example", "198.51.100.77"), domain("eu.api.aster.example", "203.0.113.77"),
    domain("status.aster.example", "203.0.113.180"), domain("files.aster.example", "192.0.2.33"), domain("staging.portal.aster.example", "192.0.2.118"), domain("shop.aster.example", "203.0.113.40"),
    domain("reports.aster.example", "192.0.2.140", { certificates: [{ ...wildcard, sha256: "7c".repeat(32), subject: "CN=reports.aster.example", names: ["reports.aster.example"], notBefore: new Date(now - 93 * DAY).toISOString(), notAfter: new Date(now - 3 * DAY).toISOString() }] }), domain("vpn.aster.example", "198.51.100.3"), domain("mail.aster.example", "198.51.100.4"),
    { type: "domain", value: "old.aster.example", observedAt: at(60 * 24 * 45), dns: [{ type: "CNAME", value: "aster-old.pages.example" }] },
    domain("aster-shop.example", "203.0.113.41"), domain("www.aster-shop.example", "203.0.113.41"),
    { type: "domain", value: "asterpay.example", observedAt: at(300), dns: [{ type: "NS", value: "ns1.parked.example" }] },
  ]);
  await send(person, aster, [{ type: "ip", value: "10.42.16.24", fields: { technical_contact: { person: "ingrid.lund@aster.example" } } }], { held: true });

  const portal443 = await db.InventoryService.where((s) => and(s.port.eq(443), s.transport.eq("tcp"), s.asset.some((a) => and(a.customerId.eq(aster), a.key.eq("10.42.16.24"))))).select("id", "assetId").first();
  if (portal443) await db.InventoryNote.create({ assetId: portal443.assetId, serviceId: portal443.id, authorId: o.adminId, text: "Both names serve the customer portal." });

  // ── Orbit AS: the same addresses, another network ──
  await send(person, orbit, [{ type: "network", value: "10.42.16.0/24", name: "Warehouse" }], { held: true });
  await send(scanner, orbit, [
    { type: "ip", value: "10.42.16.24", hostname: "pick-01.orbit.internal", observedAt: at(180), services: [service(3389, "ms-wbt-server", "Windows Remote Desktop", "")] },
    { type: "ip", value: "10.42.16.31", hostname: "label-02.orbit.internal", observedAt: at(180), services: [service(9100, "jetdirect", "", "")] },
    { type: "domain", value: "orbit.example", observedAt: at(200) },
  ], { externalId: "nmap-orbit-1", fileName: "orbit.xml" });

  // ── Havsund Ferries: only domains and cloud ──
  await send(scanner, havsund, [
    aws("203.0.113.61", "tickets.havsund.example"), aws("192.0.2.77", "api.havsund.example"), aws("198.51.100.120", "", "eu-west-1"), cloud("203.0.113.44", "www.havsund.example", "cloudflare", "", 13335, "Cloudflare, Inc.", "US"),
    domain("havsund.example", "203.0.113.44"), domain("www.havsund.example", "203.0.113.44"), domain("tickets.havsund.example", "203.0.113.61"), domain("api.havsund.example", "192.0.2.77"), domain("crew.havsund.example", "198.51.100.120"),
  ], { externalId: "nmap-havsund-1", fileName: "havsund.xml" });
  await addCaptures(db, { aster, havsund, adminId: o.adminId, agent, person });
  await addWork(db, { aster, adminId: o.adminId, serviceNow, person });

  await spread(db, [aster, orbit, havsund]);
  return { assets };
}

/** Days since these were found. All the others came in the course of the last half year. */
const FOUND: Record<string, number> = { "files.aster.example": 232, "status.aster.example": 200, "staging.portal.aster.example": 3, "192.0.2.118": 3, "203.0.113.250": 1, "asterpay.example": 9, "198.51.100.180": 20, "10.42.58.65": 2, "10.42.16.31": 4, "crew.havsund.example": 5, "198.51.100.120": 5 };

/** As if it had come in when it was seen, and not all at once. */
async function spread(db: Db, customers: string[]) {
  const theirs = sql`"customerId" = ANY(${customers}::text[])`;
  await db.run(sql`UPDATE "InventoryChange" SET at = "observedAt" WHERE ${theirs}`);
  await db.run(sql`UPDATE "InventoryAsset" SET "firstSeenAt" = LEAST("firstSeenAt", (now() AT TIME ZONE 'UTC') - make_interval(days => COALESCE((${JSON.stringify(FOUND)}::jsonb ->> key)::int, 45 + abs(hashtext(key)) % 180))) WHERE ${theirs}`);
  // That it was found, and from where it could be reached then.
  await db.run(sql`UPDATE "InventoryChange" c SET at = a."firstSeenAt", "observedAt" = a."firstSeenAt" FROM "InventoryAsset" a
    WHERE a.id = c."assetId" AND a."customerId" = ANY(${customers}::text[]) AND (c.kind = 'created' OR (c.kind = 'exposure' AND c.before ->> 'level' = 'unknown'))`);
}

/**
 * What it looked like. The sign-in page of the portal is there from the spring and from now, and so are the status page and
 * the file exchange; in two of them something is blacked out.
 */
async function addCaptures(db: Db, { aster, havsund, adminId, agent, person }: { aster: string; havsund: string; adminId: string; agent: Source; person: Source }) {
  const [mine, agents] = [{ byId: adminId, sourceId: person.id }, { byId: null, sourceId: agent.id }];
  const [started, now] = [new Date(), Date.now()];
  const printer = await db.InventoryAsset.where((a) => and(a.customerId.eq(aster), startsWith(a.hostname, "print-"))).orderBy((a) => a.ipKey.asc()).select("key").first();
  type Page = { of: string; picture: string; caption: string; url: string; minutes: number; port?: number; /** A person took it, and no agent. */ byHand?: true; hidden?: string };
  const page = (of: string, picture: string, caption: string, url: string, minutes: number, more: Partial<Page> = {}): Page => ({ of, picture, caption, url, minutes, port: 443, ...more });
  const [hour, day] = [60, 24 * 60];
  const pages: Page[] = [
    page("10.42.16.24", SIGN_IN_BEFORE, "Customer portal", "https://portal.aster.example/", SPRING),
    page("10.42.16.24", STATUS, "Service status", "https://status.aster.internal:8443/", 90, { port: 8443, byHand: true }),
    page("10.42.16.24", ACCOUNT, "Account", "https://accounts.aster.example/account", 40, { byHand: true, hidden: ACCOUNT_HIDDEN }),
    page("10.42.16.24", SIGN_IN, "Customer portal", "https://portal.aster.example/", 2),
    page("10.42.16.25", SIGN_IN, "Customer portal", "https://portal.aster.example/", 2 * day),
    page("10.42.17.38", SIGN_IN, "Customer portal", "https://accounts.aster.example/", 2 * day),
    page("10.42.32.56", PAGES.failed, "Error 502", "https://api-02.aster.internal/", 5 * hour),
    page("10.42.18.80", PAGES.build, "Pipelines", "https://build-01.aster.internal/pipelines", 7 * hour),
    page("10.42.48.12", PAGES.nas, "Stowage S4", "https://files-01.aster.internal/", 12 * day),
    page("10.42.65.18", PAGES.shop, "Aster shop", "https://shop.aster.example/", 2 * day),
    page("10.42.33.47", PAGES.database, "Open a database", "https://db-03.aster.internal/larder/", 6 * day, { byHand: true }),
    page("10.42.17.92", PAGES.queue, "Queues", "https://queue-01.aster.internal/queues", 12 * day),
    page("10.42.64.21", PAGES.wiki, "Aster wiki", "https://staff-01.aster.internal/wiki/wireless-network", 33 * day),
    ...(printer ? [page(printer.key, PAGES.printer, "Quillon 400", `http://${printer.key}/`, 33 * day)] : []),
    page("198.51.100.3", PAGES.vpn, "Tunnelgate", "https://vpn.aster.example/", 9 * day),
    page("198.51.100.4", PAGES.mail, "Kveld Mail", "https://mail.aster.example/", 9 * day),
    page("portal.aster.example", SIGN_IN, "Customer portal", "https://portal.aster.example/", 2 * day),
    page("api.aster.example", PAGES.api, "Orders, Aster API", "https://api.aster.example/docs/orders", 16 * day),
    page("status.aster.example", PAGES.statusBefore, "Aster status", "https://status.aster.example/", 96 * day),
    page("status.aster.example", PAGES.status, "Aster status", "https://status.aster.example/", 2 * day),
    page("files.aster.example", PAGES.filesBefore, "Index of /exchange", "https://files.aster.example/exchange/", SPRING, { byHand: true }),
    page("files.aster.example", PAGES.files, "You can’t open this folder", "https://files.aster.example/exchange/", 16 * day),
    page("staging.portal.aster.example", PAGES.debug, "Error page in debug mode", "https://staging.portal.aster.example/orders", 3 * hour, { byHand: true, hidden: PAGES.debugHidden }),
    page("shop.aster.example", PAGES.shop, "Aster shop", "https://shop.aster.example/", 2 * day),
    page("reports.aster.example", PAGES.reports, "Sales, last 12 weeks", "https://reports.aster.example/sales", 23 * day),
    page("old.aster.example", PAGES.gone, "There is no site here", "https://old.aster.example/", 44 * day),
    page("asterpay.example", PAGES.parked, "asterpay.example", "http://asterpay.example/", 9 * day),
    page("tickets.havsund.example", PAGES.ferry, "Havsund Ferries", "https://tickets.havsund.example/", 16 * day),
  ];
  const assets = await db.InventoryAsset.where((a) => and(a.customerId.in([aster, havsund]), a.key.in(pages.map((p) => p.of)))).select("id", "customerId", "key").all();
  const services = await db.InventoryService.where((s) => and(s.assetId.in(assets.map((a) => a.id)), s.transport.eq("tcp"))).select("id", "assetId", "port").all();
  for (const p of pages) {
    const asset = there(assets.find((a) => a.key === p.of));
    const by = p.byHand ? mine : agents;
    const name = `${p.caption.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.webp`;
    const capturedAt = new Date(now - p.minutes * MINUTE);
    const { id } = await addImage(asset, { file: Buffer.from(p.picture, "base64"), name, caption: p.caption, url: p.url, capturedAt, serviceId: services.find((s) => s.assetId === asset.id && s.port === p.port)?.id }, by, by.byId);
    if (p.hidden) await setRedacted({ id, redactedId: null }, asset, (await storeAsset(Buffer.from(p.hidden, "base64"), { kind: "inventory", originalName: name, userId: adminId })).id, mine);
    // It is in the history at that moment, and not now.
    await db.InventoryChange.where((c) => and(c.assetId.eq(asset.id), c.kind.eq("image"), c.observedAt.gte(started))).updateAndCount({ observedAt: capturedAt });
  }
}

/** What people did with it: findings that are linked, details that an engagement took over, and what waits for an answer. */
async function addWork(db: Db, { aster, adminId, serviceNow, person }: { aster: string; adminId: string; serviceNow: Source; person: Source }) {
  const now = Date.now();
  const assetOf = async (key: string) => there(await db.InventoryAsset.where({ customerId: aster, key }).first());

  // The finding is about the portal on both servers, and on the first one about the page behind it too.
  const engagement = there(await db.Engagement.where({ code: "ASTER-26-001" }).select("id").first());
  for (const [number, places] of [[1, [["10.42.16.24", 443], ["10.42.16.24", 8443], ["10.42.16.25", null]]], [2, [["10.42.33.47", null]]]] as const) {
    const finding = there(await db.Finding.where({ engagementId: engagement.id, number }).select("id", "createdById").first());
    for (const [key, port] of places) {
      const asset = await assetOf(key);
      const at = port && there(await db.InventoryService.where({ assetId: asset.id, port, transport: "tcp" }).select("id").first());
      await db.InventoryFinding.create({ findingId: finding.id, assetId: asset.id, serviceId: at ? at.id : null, key: `${finding.id}:${asset.id}:${at ? at.id : ""}:`, createdById: finding.createdById });
    }
  }

  // What the team brought along for its targets. ServiceNow has changed its mind about one of them since.
  const fields = new Map((await assetFields(db)).map((f) => [f.key, f]));
  for (const key of ["10.42.16.24", "10.42.16.25"]) {
    const asset = await assetOf(key);
    const live = ((await liveOf(db, [asset], fields)).get(asset.id) ?? []).filter((l) => USUALLY_TAKEN.includes(l.field));
    await approve(db, { engagementId: engagement.id, target: targetOf({ kind: "host", value: key }), asset, live, byId: adminId });
  }
  await deliver(db, { source: serviceNow, customerId: aster, assets: [{ type: "ip", value: "10.42.16.25", externalId: "CI100001", team: { group: "Customer experience" }, observedAt: new Date(now).toISOString() }], externalId: "sync-aster-moved" });

  // And what waits: a new address from an agent that has to ask, a value against one that a person set, and a name nobody has.
  const fuzzer = await sourceFor(db, "agent", "agent:fuzzer-examples", "Fuzzer CI", { customers: [aster], creates: "review", sees: "auto", exposure: "review", tags: "review", others: "review" });
  await deliver(db, {
    source: fuzzer, customerId: aster, externalId: "fuzzer-1",
    assets: [{ type: "ip", value: "198.51.100.219", hostname: "dev.aster.example", observedAt: new Date(now - 50 * MINUTE).toISOString(), services: [service(8000, "http", "gunicorn", "23.0")] }, { type: "ip", value: "10.42.32.56", observedAt: new Date(now - 50 * MINUTE).toISOString(), tags: ["Production"] }],
  });
  await takeIn(db, { source: person, customerId: aster, assets: [{ type: "ip", value: "10.42.33.47", environment: "Production" }], byId: adminId, held: true });
  await deliver(db, {
    source: serviceNow, customerId: aster, externalId: "sync-aster-asks",
    assets: [{ type: "ip", value: "10.42.33.47", externalId: "CI100007", environment: "Staging", observedAt: new Date(now - 20 * MINUTE).toISOString() }, { type: "ip", value: "10.42.17.38", externalId: "CI100002", owner: { person: "Tom Bakke" }, observedAt: new Date(now - 20 * MINUTE).toISOString() }],
  });
}

const service = (port: number, name: string, product: string, version: string, more: Partial<NonNullable<AssetReport["services"]>[number]> = {}): NonNullable<AssetReport["services"]>[number] => ({ port, name, ...(product && { product }), ...(version && { version }), ...more });
const PORTAL = { sha256: "a4".repeat(32), subject: "CN=portal.aster.example", issuer: "CN=Example Trust R11, O=Example Trust", names: ["portal.aster.example", "accounts.aster.example"], notBefore: new Date(Date.now() - 65 * DAY).toISOString(), notAfter: new Date(Date.now() + 25 * DAY).toISOString() };
const SERVICES: Record<string, NonNullable<AssetReport["services"]>> = {
  "portal-01": [
    service(22, "ssh", "OpenSSH", "9.9", { banner: "SSH-2.0-OpenSSH_9.9" }),
    service(80, "http", "nginx", "1.28", { endpoints: [{ host: "portal.aster.example", path: "/", responses: [{ status: 301, protocol: "HTTP/1.1" }] }] }),
    service(443, "https", "nginx", "1.28", {
      tls: true, protocols: ["TLS 1.3", "HTTP/2", "HTTP/1.1"], certificate: PORTAL, software: [{ product: "nginx", version: "1.28" }],
      endpoints: [{ host: "portal.aster.example", path: "/", responses: [{ status: 200, protocol: "HTTP/2", title: "Customer portal", server: "nginx" }], technologies: ["Vue.js"] }, { host: "accounts.aster.example", path: "/", responses: [{ status: 200, protocol: "HTTP/2", title: "Sign in" }] }],
    }),
    { ...service(443, "http3", "nginx", "1.28", { tls: true, protocols: ["TLS 1.3", "HTTP/3"] }), transport: "udp" },
    service(8443, "https", "Envoy", "1.34", { tls: true, protocols: ["TLS 1.3", "HTTP/2"], endpoints: [{ host: "status.aster.internal", path: "/", responses: [{ status: 200, title: "Service status" }] }] }),
  ],
};
