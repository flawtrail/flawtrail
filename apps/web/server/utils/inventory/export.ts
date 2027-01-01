import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { routeSummary, type EndpointData, ENVIRONMENT_FIELD, INVENTORY_FORMAT, OWNER_FIELD, OWN_INVENTORY, TEAM_FIELD, domainKey, hostPort, isWebName, providerName, targetNames, typePolicy, webAddresses, type AssetField, type AssetReport, type AssetType, type ExportFormat } from "@flawtrail/core/inventory";
import { always, and, asIs, only, sql, type Row, type Sql, type Where } from "@flawtrail/db";
import { identify, inventoryPolicy, type ServiceData } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import type { ActivityInput } from "../activity";
import type { SessionUser } from "../auth";
import type { Filters } from "../inventory";
import { ownerOf } from "./list";

// Assets as a file: a table, our own format, or a list for a scanner. There can be 500,000 of them, so they are read some at a
// time, each part a question of its own to the database, and what is read goes out before the next is asked for. What is in
// it is what this person sees on the page of an asset (detail.ts). What is in no file: notes, findings, screenshots, the
// history, and what sources sent.

type Assets = Where<"InventoryAsset">;

export interface Export {
  format: ExportFormat;
  user: SessionUser;
  /** Whose they are. Null: the organisation's own. */
  customer: { key: string; name: string } | null;
  which: Assets;
  sees: Sees;
  /** How many assets are in the file, and how many of those that were chosen have nothing to put in it. */
  count: number;
  left: number;
  /** Only this one was chosen. */
  one: { id: string; key: string } | null;
}
interface Sees {
  fields: ReadonlyMap<string, AssetField>;
  /** The settings can leave these out for every asset. */
  services: boolean;
  endpoints: boolean;
}

/** What there is to download of these assets, or 404 when nothing would be in the file. */
export async function exportOf(user: SessionUser, { which, customerId }: { which: Assets; customerId: string | null }, format: ExportFormat): Promise<Export> {
  const [{ fields }, policy, customer] = await Promise.all([listRules(user, customerId), inventoryPolicy(db, customerId), customerId ? db.Customer.where({ id: customerId }).select("key", "name").first() : null]);
  const shown = (part: "service" | "endpoint") => typePolicy(policy, part).shown;
  const sees: Sees = { fields, services: shown("service"), endpoints: shown("service") && shown("endpoint") };
  const [n] = await db.rows(sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE ${hasLine(format, user, sees)})::int AS count, min(a.id) AS id, min(a.key) AS key FROM (SELECT * FROM ${only("InventoryAsset", which)}) a`, { total: "int", count: "int", id: "text?", key: "text?" });
  const { total, count, id, key } = n!;
  if (!total) throw sayError(404, "inventory.noAssets");
  if (!count) throw sayError(404, `inventory.nothingToExport.${format as Exclude<ExportFormat, "csv" | "json">}`);
  return { format, user, customer, which, sees, count, left: total - count, one: total === 1 ? { id: id!, key: key! } : null };
}

/** Which assets (a) have a line in this file. */
function hasLine(format: ExportFormat, user: SessionUser, sees: Sees): Sql {
  const serves = (rule: Sql) => (sees.services ? sql`EXISTS (SELECT 1 FROM "InventoryService" s WHERE s."assetId" = a.id AND s.state = 'open' AND ${rule})` : sql`false`);
  const answers = (rule: Sql) => (sees.endpoints ? sql`EXISTS (SELECT 1 FROM "InventoryEndpoint" e WHERE e."serviceId" = s.id AND ${rule})` : sql`false`);
  switch (format) {
    case "services":
      return serves(sql`true`);
    case "addresses":
      return sql`a.type = 'ip'`;
    case "ports":
      return sql`a.type = 'ip' AND ${serves(sql`s.transport = 'tcp'`)}`;
    case "web":
      return sql`a.type = 'ip' AND ${serves(sql`s.transport = 'tcp' AND (s.name ~* '^(ssl[/|])?https?\\y' OR ${answers(sql`e.kind = 'http'`)})`)}`;
    case "names": {
      const leads = sql`EXISTS (SELECT 1 FROM "InventoryRelation" r JOIN ${only("InventoryAsset", inventoryScope(user))} ON "InventoryAsset".id = r."fromId" WHERE r."toId" = a.id AND r.kind = 'resolves_to' AND r."endedAt" IS NULL AND "InventoryAsset".type = 'domain')`;
      const reported = user.outside ? sql`false` : sql`EXISTS (SELECT 1 FROM "InventoryFact" f WHERE f."assetId" = a.id AND f.field = 'names')`;
      const asked = serves(answers(sql`e.host <> '' AND e.host !~ '^[0-9.]+$|:'`));
      return sql`CASE a.type WHEN 'network' THEN false WHEN 'domain' THEN a.key NOT LIKE '*%' ELSE (a.hostname <> '' AND a.hostname !~ '[[:space:]]') OR ${leads} OR ${reported} OR ${asked} END`;
    }
    default:
      return sql`true`;
  }
}

// ── The file ──

/** So many ids are looked up at once: with a filter, finding them is what takes the time. And so many assets are read at once. */
const IDS = 20_000;
const AT_ONCE = 500;
/** In the order of the addresses, and names after them. From the last one on, so nothing is open between two parts. */
async function* idsOf(x: Export): AsyncGenerator<string[]> {
  const place = asIs(`COALESCE(a."ipKey", 'x' || a.key)`);
  let last = { id: "", place: "" };
  for (;;) {
    const found = await db.rows(
      sql`SELECT a.id, ${place} AS place FROM (SELECT * FROM ${only("InventoryAsset", x.which)}) a WHERE (${hasLine(x.format, x.user, x.sees)}) AND (${place}, a.id) > (${last.place}, ${last.id}) ORDER BY 2, 1 LIMIT ${IDS}`,
      { id: "text", place: "text" },
    );
    for (let i = 0; i < found.length; i += AT_ONCE) yield found.slice(i, i + AT_ONCE).map((r) => r.id);
    if (found.length < IDS) return;
    last = found.at(-1)!;
  }
}

interface Writer {
  head?: string;
  foot?: string;
  between?: string;
  /** What these assets have in the file: a line, several, or none. */
  part: (ids: string[]) => Promise<string[]>;
}
/** The file, a part at a time. */
export async function* written(x: Export): AsyncGenerator<string> {
  const { head = "", foot = "", between = "", part } = WRITERS[x.format](x);
  if (head) yield head;
  let first = true;
  for await (const ids of idsOf(x)) {
    const lines = await part(ids);
    if (!lines.length) continue;
    yield (first ? "" : between) + lines.join(between);
    first = false;
  }
  if (foot) yield foot;
}

const WRITERS: Record<ExportFormat, (x: Export) => Writer> = {
  csv: (x) => table(columnsOf(x.sees), async (ids) => {
    const [assets, ports] = await Promise.all([aboutOf(x, ids), portsOf(x, ids)]);
    return assets.map((a) => ({ a, ports: ports.get(a.id) ?? "" }));
  }),
  services: (x) => table(serviceColumns(x.sees), async (ids) => {
    const [assets, services] = await Promise.all([aboutOf(x, ids), openServices(ids)]);
    return assets.flatMap((a) => (services.get(a.id) ?? []).map((s) => ({ a, s })));
  }),
  json: (x) => {
    const about = { format: INVENTORY_FORMAT, customer: x.customer?.key ?? OWN_INVENTORY, run: { tool: "Flawtrail", finishedAt: new Date().toISOString() } };
    // One asset is there to be read. Of many, each has a line of its own.
    if (x.one) return { part: async (ids) => [`${JSON.stringify({ ...about, assets: await reportsOf(x, ids) }, null, 2)}\n`] };
    return { head: `${JSON.stringify(about).slice(0, -1)},"assets":[\n`, between: ",\n", foot: "\n]}\n", part: async (ids) => (await reportsOf(x, ids)).map((a) => JSON.stringify(a)) };
  },
  addresses: () => list(async (ids) => (await inOrder(ids, await db.InventoryAsset.where((a) => a.id.in(ids)).select("id", "key").all())).map((a) => a.key)),
  ports: () => list(async (ids) => (await withServices(ids)).flatMap(({ key, services }) => services.filter((s) => s.transport === "tcp").map((s) => hostPort(key, s.port)))),
  web: (x) => list(async (ids) => (await withServices(ids)).flatMap(({ key, services }) => services.flatMap((s) => webOf(x, key, s)))),
  names: (x) => list(async (ids) => {
    const [assets, services, names] = await Promise.all([db.InventoryAsset.where((a) => a.id.in(ids)).select("id", "type", "key", "hostname").all(), x.sees.endpoints ? openServices(ids) : new Map<string, OpenService[]>(), namesOf(x, ids)]);
    return inOrder(ids, assets).flatMap((a) => targetNames(a.type === "domain" ? [a.key] : [a.hostname, ...(names.get(a.id) ?? []), ...(services.get(a.id) ?? []).flatMap((s) => s.endpoints.map((e) => e.host))]));
  }),
};
const inOrder = <T extends { id: string }>(ids: string[], rows: T[]): T[] => {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
};

/** A list for a scanner. The same address can be in two networks, and a name can lead to several: once is enough. */
function list(lines: (ids: string[]) => Promise<string[]>): Writer {
  const there = new Set<string>();
  return {
    part: async (ids) => {
      // What is the same mostly comes close together, so it needn't remember all of a large inventory.
      if (there.size > 200_000) there.clear();
      return (await lines(ids)).filter((l) => !there.has(l) && there.add(l)).map((l) => `${l}\n`);
    },
  };
}

// ── Tables ──

type Column<R> = [name: string, value: (row: R) => unknown];
/** With the names of the columns that an import reads (formats/csv.ts in core). */
function table<R>(columns: Column<R>[], rows: (ids: string[]) => Promise<R[]>): Writer {
  const line = (cells: unknown[]) => `${cells.map(csvCell).join(",")}\r\n`;
  // Excel reads other letters than a to z only with the mark in front.
  return { head: `\uFEFF${line(columns.map(([name]) => name))}`, part: async (ids) => (await rows(ids)).map((r) => line(columns.map(([, value]) => value(r)))) };
}
const second = (d: Date | null) => d?.toISOString().replace(/\.\d+Z$/, "Z") ?? "";
const several = (list: readonly string[]) => list.join("; ");

type About = Awaited<ReturnType<typeof aboutOf>>[number];
/** Who answers for it and what it is for, as far as they see those fields. */
const belongs = <R extends { a: About }>({ fields }: Sees): Column<R>[] => [
  ...(fields.has(ENVIRONMENT_FIELD) ? [["Environment", ({ a }) => a.environment] satisfies Column<R>] : []),
  ["System", ({ a }) => a.system?.name],
  ...(fields.has(OWNER_FIELD) ? [["Owner", ({ a }) => several(a.who(OWNER_FIELD).map((w) => w.name))] satisfies Column<R>] : []),
  ...(fields.has(TEAM_FIELD) ? [["Team", ({ a }) => several(a.who(TEAM_FIELD).map((w) => w.name))] satisfies Column<R>] : []),
];
const columnsOf = (sees: Sees): Column<{ a: About; ports: string }>[] => [
  ["Type", ({ a }) => a.type], ["Value", ({ a }) => valueOf(a)], ["Name", ({ a }) => (a.name === valueOf(a) ? "" : a.name)], ["Hostname", ({ a }) => a.hostname], ["Network", ({ a }) => networkOf(a)],
  ["Exposure", ({ a }) => a.exposure], ["Exposed via", ({ a }) => a.exposedVia],
  ...belongs<{ a: About; ports: string }>(sees),
  ["Ports", ({ ports }) => ports], ["OS", ({ a }) => a.os],
  ["Provider", ({ a }) => providerName(a.provider)], ["Region", ({ a }) => a.region], ["ASN", ({ a }) => a.asn], ["AS name", ({ a }) => a.asnName], ["Country", ({ a }) => a.country],
  ["Tags", ({ a }) => several([...new Set([...a.tags, ...a.inheritedTags])])], ["Status", ({ a }) => a.state], ["First seen", ({ a }) => second(a.firstSeenAt)], ["Last seen", ({ a }) => second(a.lastSeenAt)],
  ...ownFields(sees).map((f): Column<{ a: About }> => [f.label, ({ a }) => inCell(isPeople(f) ? a.who(f.key).map((w) => w.name) : a.value(f))]),
];
const serviceColumns = (sees: Sees): Column<{ a: About; s: OpenService }>[] => [
  ["Type", ({ a }) => a.type], ["Value", ({ a }) => valueOf(a)], ["Hostname", ({ a }) => a.hostname],
  ["Port", ({ s }) => s.port], ["Transport", ({ s }) => s.transport], ["Service", ({ s }) => s.name], ["Product", ({ s }) => s.product], ["Version", ({ s }) => s.version], ["TLS", ({ s }) => (s.tls ? "yes" : "")],
  ["Web addresses", ({ a, s }) => (a.type === "ip" ? webOf({ sees }, a.key, s).join(" ") : "")],
  ["Network", ({ a }) => networkOf(a)], ["Exposure", ({ a }) => a.exposure],
  ...belongs<{ a: About; s: OpenService }>(sees),
  ["OS", ({ a }) => a.os], ["Tags", ({ a }) => several([...new Set([...a.tags, ...a.inheritedTags])])], ["Last seen", ({ s }) => second(s.lastSeenAt)],
];
const BUILT_IN: readonly string[] = [ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD];
/** The administrator's own fields, without those that have a column of their own. */
const ownFields = ({ fields }: Sees): AssetField[] => [...fields.values()].filter((f) => !BUILT_IN.includes(f.key));
const isPeople = (f: AssetField) => f.type === "person" || f.type === "group";
const inCell = (v: unknown): unknown => (Array.isArray(v) ? several(v.map(String)) : v === true ? "yes" : v === false ? "no" : v);

// ── What is read ──

/** What an import finds it by again. An application is called by its name, unless somebody gave it another one since. */
function valueOf(a: { type: string; key: string; name: string }): string {
  const named = ["host", "device", "application"].includes(a.type) && a.name ? identify(a.type as AssetType, a.name) : null;
  return named && "key" in named && named.key === a.key ? a.name : a.key;
}
const networkOf = (a: { space: { name: string; kind: string } | null }) => (a.space?.kind === "internal" ? a.space.name : "");

async function aboutOf({ user, sees }: Export, ids: string[]) {
  const rows = await db.InventoryAsset.where((a) => a.id.in(ids))
    .select("id", "type", "key", "name", "hostname", "exposure", "exposedVia", "environment", "provider", "region", "asn", "asnName", "country", "os", "tags", "inheritedTags", "firstSeenAt", "lastSeenAt", "state", "fields")
    .include("space", (s) => s.select("name", "kind"))
    .include("system", (s) => s.where(systemScope(user.inventory?.through ?? user)).select("key", "name"))
    .include("contacts", (c) => c.orderBy((x) => x.order.asc()).select("field", "name").include("user", (u) => u.select("id", "name")).include("group", (g) => g.select("id", "name")))
    .all();
  const pointed = await pointedAt(user, ownFields(sees), rows);
  return inOrder(ids, rows).map((a) => ({
    ...a,
    who: (field: string) => a.contacts.filter((c) => c.field === field).map(ownerOf),
    /** A field of an administrator's own. A system or an asset by what it is called: an id says nothing elsewhere. */
    value: (f: AssetField): unknown => {
      const v = (a.fields as Record<string, unknown>)[f.key];
      if (f.type !== "system" && f.type !== "asset") return v;
      const called = [v].flat().flatMap((id) => pointed.get(String(id)) ?? []);
      return f.multiple ? called : called[0];
    },
  }));
}
/** What the systems and assets in fields are called, those that they can see. */
async function pointedAt(user: SessionUser, fields: AssetField[], rows: { fields: unknown }[]): Promise<Map<string, string>> {
  const idsIn = (type: string) => {
    const keys = fields.filter((f) => f.type === type).map((f) => f.key);
    return [...new Set(rows.flatMap((r) => keys.flatMap((k) => [(r.fields as Record<string, unknown>)[k]].flat()).filter((v) => typeof v === "string")))];
  };
  const [systems, assets] = [idsIn("system"), idsIn("asset")];
  const found = await Promise.all([
    systems.length ? db.System.where(systemScope(user.inventory?.through ?? user)).where((s) => s.id.in(systems)).select("id", "key").all() : [],
    assets.length ? db.InventoryAsset.where(inventoryScope(user)).where((a) => a.id.in(assets)).select("id", "key").all() : [],
  ]);
  return new Map(found.flat().map((r) => [r.id, r.key]));
}

/** "22/tcp, 443/tcp" */
async function portsOf({ sees }: Export, ids: string[]): Promise<Map<string, string>> {
  if (!sees.services) return new Map();
  const rows = await db.rows(sql`SELECT "assetId" AS id, string_agg(port || '/' || transport, ', ' ORDER BY port, transport) AS ports FROM "InventoryService" WHERE "assetId" = ANY(${ids}::text[]) AND state = 'open' GROUP BY 1`, { id: "text", ports: "text" });
  return new Map(rows.map((r) => [r.id, r.ports]));
}

const byAsset = <T extends { assetId: string }>(rows: T[]) => Map.groupBy(rows, (r) => r.assetId);
type OpenService = Awaited<ReturnType<typeof readServices>>[number];
const readServices = (ids: string[]) =>
  db.InventoryService.where((s) => and(s.assetId.in(ids), s.state.eq("open")))
    .orderBy([(s) => s.port.asc(), (s) => s.transport.asc()])
    .select("assetId", "port", "transport", "name", "product", "version", "tls", "lastSeenAt")
    .include("endpoints", (e) => e.orderBy((x) => x.host.asc()).select("host", "kind"))
    .all();
const openServices = async (ids: string[]): Promise<Map<string, OpenService[]>> => byAsset(await readServices(ids));
async function withServices(ids: string[]) {
  const [assets, services] = await Promise.all([db.InventoryAsset.where((a) => a.id.in(ids)).select("id", "key").all(), openServices(ids)]);
  return inOrder(ids, assets).map(({ id, key }) => ({ key, services: services.get(id) ?? [] }));
}
/** Where one finds a website on it, if it is one. */
function webOf({ sees }: Pick<Export, "sees">, address: string, s: OpenService): string[] {
  const hosts = sees.endpoints ? s.endpoints.filter((e) => e.kind === "http").map((e) => e.host) : [];
  return s.transport === "tcp" && (hosts.length || isWebName(s.name)) ? webAddresses(address, { ...s, hosts }) : [];
}

/** Names that lead to them, as on the page of an asset: domains, and for those who work here what sources reported. */
async function namesOf({ user }: Export, ids: string[]): Promise<Map<string, string[]>> {
  const [leads, reported] = await Promise.all([
    db.InventoryRelation.where((r) => and(r.toId.in(ids), r.kind.eq("resolves_to"), r.endedAt.isNull())).select("toId").include("from", (f) => f.where(inventoryScope(user)).where({ type: "domain" }).select("key")).all(),
    user.outside ? [] : db.InventoryFact.where((f) => and(f.assetId.in(ids), f.field.eq("names"))).select("assetId", "value").all(),
  ]);
  const out = new Map<string, string[]>();
  const add = (id: string, names: string[]) => out.set(id, [...(out.get(id) ?? []), ...names]);
  for (const r of leads) if (r.from) add(r.toId, [r.from.key]);
  for (const f of reported) add(f.assetId, f.value as string[]);
  return out;
}

// ── Our own format ──

/** Without what is empty: there, that says nothing. */
function filled<T extends object>(o: T): T {
  const empty = (v: unknown) => v === undefined || v === null || v === "" || (typeof v === "object" && !(v instanceof Date) && !Object.keys(v).length);
  return Object.fromEntries(Object.entries(o).filter(([, v]) => !empty(v))) as T;
}
const iso = (d: Date | null | undefined) => d?.toISOString();

/** As docs/INVENTORY-FORMAT.md has them, so that another Flawtrail, or this one, can take them in again. */
async function reportsOf(x: Export, ids: string[]): Promise<AssetReport[]> {
  const { user, sees } = x;
  const inside = !user.outside;
  const [assets, names, services, exposures, uses, dns, relations] = await Promise.all([
    aboutOf(x, ids),
    namesOf(x, ids),
    sees.services ? db.InventoryService.where((s) => s.assetId.in(ids)).orderBy([(s) => s.port.asc(), (s) => s.transport.asc()]).include("endpoints", (e) => e.orderBy([(p) => p.host.asc(), (p) => p.path.asc()])).all().then(byAsset) : new Map<string, never>(),
    db.InventoryExposure.where((e) => and(e.assetId.in(ids), e.level.neq("unknown"))).orderBy((e) => e.observedAt.desc()).select("assetId", "serviceId", "level", "how", "via", "note", "observedAt").all().then(byAsset),
    db.InventoryCertificateUse.where((u) => and(u.assetId.in(ids), u.endedAt.isNull())).orderBy((u) => u.lastSeenAt.desc()).select("assetId", "serviceId").include("certificate", (c) => always(c)).all().then(byAsset),
    db.InventoryDns.where((d) => and(d.assetId.in(ids), d.endedAt.isNull())).orderBy([(d) => d.type.asc(), (d) => d.value.asc()]).select("assetId", "type", "value", "ttl", "lastSeenAt").all().then(byAsset),
    db.InventoryRelation.where((r) => and(r.fromId.in(ids), r.endedAt.isNull())).select("fromId", "kind", "lastSeenAt").include("to", (t) => t.where(inventoryScope(user)).select("type", "key", "name")).all().then((all) => Map.groupBy(all, (r) => r.fromId)),
  ]);
  return assets.flatMap((a) => {
    const its = services.get(a.id) ?? [];
    const certificates = uses.get(a.id) ?? [];
    // A port has one certificate there. Others that it was seen with are the asset's.
    const on = new Map(its.flatMap((s) => { const u = certificates.find((c) => c.serviceId === s.id); return u ? [[s.id, u] as const] : []; }));
    const spread = new Set(on.values());
    const who = (field: string) => a.who(field).map((w) => (w.kind === "human" ? { person: w.name } : w.kind === "group" ? { group: w.name } : w.name));
    /** One of them has a place of its own. More of them are a field like any other. */
    const single = (field: string) => (sees.fields.has(field) && who(field).length === 1 ? who(field)[0] : undefined);
    const fields = [...sees.fields.values()].flatMap((f): [string, unknown][] => {
      if (f.key === ENVIRONMENT_FIELD || (BUILT_IN.includes(f.key) && single(f.key))) return [];
      return [[f.key, isPeople(f) ? who(f.key) : a.value(f)]];
    });
    return inParts(filled({
      type: a.type as AssetType,
      value: valueOf(a),
      name: a.name === valueOf(a) ? "" : a.name,
      network: networkOf(a),
      observedAt: iso(a.lastSeenAt),
      // Only a register has it, so nobody has seen it.
      seen: a.lastSeenAt ? undefined : false,
      hostname: a.hostname,
      names: a.type === "domain" || a.type === "network" ? [] : [...new Set(names.get(a.id))].filter((n) => n !== a.key && n !== domainKey(a.hostname)).sort(),
      system: a.system?.key,
      environment: sees.fields.has(ENVIRONMENT_FIELD) ? a.environment : "",
      owner: single(OWNER_FIELD),
      team: single(TEAM_FIELD),
      os: a.os,
      tags: a.tags,
      hosting: filled({ provider: a.provider, region: a.region, asn: a.asn ?? undefined, asnName: a.asnName, country: a.country }),
      exposure: (exposures.get(a.id) ?? []).map((e) => {
        const s = its.find((one) => one.id === e.serviceId);
        return filled({ level: e.level as "exposed", how: e.how as "direct", via: e.via, port: s?.port, transport: s?.transport as "tcp", note: inside ? e.note : "", observedAt: iso(e.observedAt) });
      }),
      fields: filled(Object.fromEntries(fields)) as AssetReport["fields"],
      services: its.map((s) => {
        const { protocols, banner, software, fingerprints } = s.data as ServiceData;
        return filled({
          port: s.port, transport: s.transport as "tcp", state: s.state as "open", name: s.name, product: s.product, version: s.version, tls: s.tls || undefined, protocols, banner: inside ? banner : "", software, fingerprints,
          certificate: on.has(s.id) ? certificateOf(on.get(s.id)!.certificate) : undefined,
          endpoints: sees.endpoints ? s.endpoints.map((e) => filled({ host: e.host, path: e.path, kind: e.kind, observedAt: iso(e.lastSeenAt), ...(e.method && { method: e.method }), ...routeSummary(e.data as EndpointData) })) : [],
          observedAt: iso(s.lastSeenAt),
        });
      }),
      certificates: certificates.filter((u) => !spread.has(u)).map((u) => certificateOf(u.certificate)),
      dns: (dns.get(a.id) ?? []).map((d) => filled({ type: d.type, value: d.value, ttl: d.ttl ?? undefined, observedAt: iso(d.lastSeenAt) })),
      relations: (relations.get(a.id) ?? []).flatMap((r) => (r.to ? [{ kind: r.kind as "uses", to: { type: r.to.type as AssetType, value: valueOf(r.to) }, observedAt: iso(r.lastSeenAt) }] : [])),
      retired: a.state === "retired" || undefined,
    }));
  });
}
const certificateOf = (c: Row<"InventoryCertificate">) => filled({ sha256: c.sha256, subject: c.subject, issuer: c.issuer, names: c.names, serial: c.serial, notBefore: iso(c.notBefore), notAfter: iso(c.notAfter), chain: c.chain });

/** How long a list in one asset can be (report.ts in core). */
const MOST = { names: 200, tags: 50, exposure: 50, certificates: 200, dns: 500, relations: 500 } as const;
const MOST_ENDPOINTS = 500;
/** The rest of a longer one comes after it, as the same asset once more: an import refuses an asset with too much in it. */
function inParts(a: AssetReport): AssetReport[] {
  const lists = Object.entries(MOST) as [keyof typeof MOST, number][];
  const parts = Math.max(1, ...lists.map(([k, most]) => Math.ceil((a[k]?.length ?? 0) / most)), ...(a.services ?? []).map((s) => Math.ceil((s.endpoints?.length ?? 0) / MOST_ENDPOINTS)));
  if (parts === 1) return [a];
  const { type, value, network, observedAt, seen } = a;
  return Array.from({ length: parts }, (_, n) => {
    const cut = <T>(list: readonly T[] | undefined, most: number) => list?.slice(n * most, (n + 1) * most) ?? [];
    const services = (a.services ?? []).map((s) => ({ ...(n ? { port: s.port, transport: s.transport, state: s.state, observedAt: s.observedAt } : s), endpoints: cut(s.endpoints, MOST_ENDPOINTS) }));
    return filled({ ...(n ? { type, value, network, observedAt, seen } : a), ...Object.fromEntries(lists.map(([k, most]) => [k, cut<unknown>(a[k], most)])), services: n ? services.filter((s) => s.endpoints.length) : services.map((s) => filled(s)) });
  });
}

// ── Sending it, and what is noted ──

/** A large one keeps the database busy for a while. */
export const exportLimit = async (event: H3Event, user: SessionUser): Promise<void> => void (await throttle(event, `export-inventory:${user.id}`, { limit: 20, windowMs: 60_000, lockMs: 60_000 }));

const KINDS: Record<ExportFormat, { type: string; ending: string; name: string }> = {
  csv: { type: "text/csv", ending: "csv", name: "assets" },
  services: { type: "text/csv", ending: "csv", name: "services" },
  json: { type: "application/json", ending: "json", name: "assets" },
  addresses: { type: "text/plain", ending: "txt", name: "addresses" },
  ports: { type: "text/plain", ending: "txt", name: "ports" },
  web: { type: "text/plain", ending: "txt", name: "web" },
  names: { type: "text/plain", ending: "txt", name: "names" },
};
function fileName({ format, customer, one }: Export): string {
  const { ending, name } = KINDS[format];
  // A colon and a slash can't be in the name of a file on every computer.
  const plain = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "-");
  if (one) return `${plain(one.key)}${format === "csv" || format === "json" ? "" : `-${name}`}.${ending}`;
  return `${plain((customer?.key ?? "inventory").toLowerCase())}-${name}-${new Date().toISOString().slice(0, 10)}.${ending}`;
}

/** Sends it while it is made. When something goes wrong on the way, the connection breaks: a part of a file mustn't look like all of it. */
export async function sendExport(event: H3Event, x: Export): Promise<void> {
  setResponseHeaders(event, { "content-type": `${KINDS[x.format].type}; charset=utf-8`, "content-disposition": contentDisposition(fileName(x)), "cache-control": "no-store", "x-left-out": String(x.left) });
  try {
    await pipeline(Readable.from(written(x)), event.node.res);
  } catch (e) {
    // They stopped it, or went away.
    if ((e as { code?: string }).code !== "ERR_STREAM_PREMATURE_CLOSE") throw e;
  }
}

/** For the audit log, before the first line goes out: also what is stopped halfway was taken. */
export async function exportSaid(x: Export, filters?: Filters): Promise<Pick<ActivityInput, "action" | "entityType" | "entityId" | "metadata">> {
  const { format, one, count, left, customer } = x;
  const whose = customer?.name ?? OWN_INVENTORY;
  if (one) return { action: "exported_asset", entityType: "inventory", entityId: one.id, metadata: { name: one.key, customer: whose, format } };
  const chosen = filters ? null : (await db.InventoryAsset.where(x.which).orderBy((a) => a.id.asc()).limit(50).select("key").all()).map((a) => a.key);
  const said = Object.entries(filters ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${String(v)}`).join("; ");
  return { action: "exported_assets", entityType: "inventory", entityId: null, metadata: { name: whose, format, count, ...(left && { leftOut: left }), ...(chosen ? { assets: chosen } : { filters: said }) } };
}
