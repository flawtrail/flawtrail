import { hiddenTypes, typePolicy, type AssetType, type Exposure, type RelationKind } from "@flawtrail/core/inventory";
import { only, sql, type Row } from "@flawtrail/db";
import { assetFields, inventoryPolicy } from "@flawtrail/db/inventory";
import type { z } from "zod";
import type { graphQuery } from "./graph-input";
import type { SessionUser } from "../auth";
import { relationshipScope, relationshipAt } from "./relationships";
import { findingScope } from "../access";
import { OWNERS } from "../inventory";
import { subnetOf } from "./detail";
import { ownerOf } from "./list";

type Query = z.infer<typeof graphQuery>;
type Asset = Row<"InventoryAsset">;
export type GraphKind = AssetType | "owner" | "service" | "certificate" | "api" | "route" | "finding";
export interface GraphNode {
  id: string;
  kind: GraphKind;
  label: string;
  assetId?: string;
  serviceId?: string;
  certificateId?: string;
  findingId?: string;
  severity?: string;
  state?: string;
  seen?: string;
  count?: number;
  exposure?: Exposure;
  detail?: string;
}
export interface GraphEdge {
  relationshipId?: string;
  from: string;
  to: string;
  kind: RelationKind | "contains" | "owned_by" | "runs" | "serves" | "affects" | "presents" | "named";
}
const idOf = (id: string) => "asset:" + id;

// Every branch is scoped in SQL before limiting. Only the small visible frontier is expanded.
// Nothing here selects observation bodies, certificates' raw data, endpoint JSON or finding descriptions.
export async function assetGraph(user: SessionUser, asset: Asset, q: Query) {
  const { id, customerId } = asset;
  const policy = await inventoryPolicy(db, customerId);
  const hidden = hiddenTypes(policy);
  if (hidden.includes(asset.type as AssetType)) throw sayError(404, "missing.asset");
  const services = typePolicy(policy, "service").shown;
  const endpoints = services && typePolicy(policy, "endpoint").shown;
  const at = q.at ? new Date(q.at + "T23:59:59.999Z") : null;
  if (at && (user.outside || q.at! > new Date().toISOString().slice(0, 10))) throw sayError(403, "role");
  const visible = only("InventoryAsset", relationshipScope(user, customerId, policy));
  const directed = q.direction !== "both";
  if (directed) q = { ...q, view: "links" };
  const root = idOf(id);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const more = new Set<string>();
  const all = q.view === "all";
  const second = q.hops === 2;
  const size = all ? 4 : 10;
  const page = sql`LIMIT ${size + 1} OFFSET ${(q.page - 1) * size}`;
  function take<T>(which: string, rows: T[]) {
    if (rows.length > size) more.add(which);
    return rows.slice(0, size);
  }
  function connect(from: string, to: string, kind: GraphEdge["kind"], relationshipId?: string) {
    if (from !== to) edges.set(from + ":" + kind + ":" + to, { from, to, kind, ...(relationshipId && { relationshipId }) });
  }
  function add(node: GraphNode) {
    nodes.set(node.id, node);
    return node.id;
  }
  function addAsset(row: Pick<Asset, "id" | "type" | "key" | "exposure" | "state"> & { seen?: string | null; name?: string }) {
    return add({ id: idOf(row.id), assetId: row.id, kind: row.type as AssetType, label: row.type === "application" && row.name || row.key,
      ...(!at && { state: row.state, exposure: row.exposure as Exposure, seen: row.seen ?? undefined }) });
  }
  addAsset({ ...asset, seen: asset.lastSeenAt?.toISOString() });
  const activeLink = at ? sql`r."firstSeenAt" <= ${at} AND (r."endedAt" IS NULL OR r."endedAt" > ${at})` : sql`r."endedAt" IS NULL`;
  // The first retained change after the cutoff describes the state at the
  // cutoff. A later reopen clears goneAt, so the current row alone is insufficient.
  // Read the asset's changes once, not once per port.
  const serviceHistory = at ? sql`
    LEFT JOIN (
      SELECT DISTINCT ON (what) what, before->>'state' AS state
      FROM "InventoryChange" WHERE "assetId" = ${id} AND kind = 'service' AND "observedAt" > ${at}
      ORDER BY what, "observedAt", at, id
    ) past ON past.what = s.port::text || '/' || s.transport` : sql``;
  const activeService = at ? sql`s."firstSeenAt" <= ${at} AND COALESCE(past.state, s.state) = 'open'` : sql`s.state = 'open'`;
  const columns = sql`"InventoryAsset".id, "InventoryAsset".type, "InventoryAsset".key, "InventoryAsset".name, "InventoryAsset".exposure, "InventoryAsset".state`;
  const fields = { id: "text", type: "text", key: "text", name: "text", exposure: "text", state: "text" } as const;
  const linked = (parents: string[], deeper: boolean) => db.rows(sql`
    SELECT p.id AS parent, x.id, x.type, x.key, x.name, x.exposure, x.state, x.link, x.kind, x.origin FROM unnest(${parents}::text[]) p(id)
    CROSS JOIN LATERAL (
      SELECT other.*, links.link, links.kind, links."fromId" AS origin, links."toId", links.held, links."lastSeenAt"
      FROM (
        SELECT r.id AS link, r.held, r."lastSeenAt", r."fromId", r."toId", r.kind, CASE WHEN r."fromId" = p.id THEN r."toId" ELSE r."fromId" END AS peer
        FROM "InventoryRelation" r
        WHERE ${q.direction === "incoming" ? sql`r."toId" = p.id` : q.direction === "outgoing" ? sql`r."fromId" = p.id` : sql`(r."fromId" = p.id OR r."toId" = p.id)`}
          AND ${relationshipAt(at)}
        ORDER BY r.held DESC, CASE WHEN r.held THEN r."lastSeenAt" END DESC, r."fromId", r."toId", r.kind OFFSET 0
      ) links
      CROSS JOIN LATERAL (
        -- Look up one peer by primary key, then apply the same visibility rule
        -- before pagination. With stale statistics PostgreSQL sometimes scans
        -- an entire customer's place index once for every incoming edge.
        WITH "InventoryAsset" AS (SELECT * FROM "InventoryAsset" WHERE id = links.peer LIMIT 1)
        SELECT ${columns} FROM ${visible} WHERE "InventoryAsset".id <> ${id} OFFSET 0
      ) other
      ORDER BY links.held DESC, CASE WHEN links.held THEN links."lastSeenAt" END DESC, links."fromId", links."toId", links.kind
      ${deeper ? sql`LIMIT 2` : page}
    ) x
    -- Keep the lookahead row last until take() has removed it.
    ORDER BY p.id, x.held DESC, CASE WHEN x.held THEN x."lastSeenAt" END DESC, x.origin, x."toId", x.kind`, { ...fields, link: "text", kind: "text", parent: "text", origin: "text" });
  function link(r: Awaited<ReturnType<typeof linked>>[number]) {
    addAsset(r);
    connect(idOf(r.origin), idOf(r.origin === r.parent ? r.id : r.parent), r.kind as RelationKind, r.link);
  }
  async function relations() {
    if (!all && q.view !== "links") return;
    const links = take("links", await linked([id], false));
    links.forEach(link);
    if (second && links.length) {
      const front = [...new Set(links.map(r => r.id))].slice(0, 4);
      for (const row of await linked(front, true)) link(row);
    }
    if (at || directed) return;
    if (asset.type === "network" && asset.ipKey && asset.ipLast && !hidden.includes("ip")) {
      const rows = await db.rows(sql`SELECT ${columns} FROM ${visible} WHERE "spaceId" = ${asset.spaceId}
        AND type = 'ip' AND "ipKey" BETWEEN ${asset.ipKey} AND ${asset.ipLast} AND state = 'active'
        ORDER BY "ipKey", id ${page}`, fields);
      for (const member of take("members", rows)) connect(root, addAsset(member), "contains");
    }
    if (q.page > 1) return;
    if (asset.hostname && !links.some(r => r.key === asset.hostname) && asset.hostname !== asset.key && !hidden.includes("domain")) {
      connect(root, add({ id: "hostname:" + id, kind: "domain", label: asset.hostname }), "named");
    }
    if (asset.ipKey && !hidden.includes("network")) {
      const network = await subnetOf(user, asset);
      if (network) {
        const key = network.id ? idOf(network.id) : "range:" + id;
        if (!nodes.has(key)) add({ id: key, kind: "network", assetId: network.id ?? undefined, label: network.net });
        connect(key, root, "contains");
      }
    }
    const owners = (await assetFields(db)).filter(f => OWNERS.includes(f.key) && (!user.outside || f.shared)).map(f => f.key);
    if (!owners.length) return;
    const contacts = await db.InventoryContact.where({ assetId: id }).where(c => c.field.in(owners))
      .orderBy(c => c.order.asc()).limit(2).select("id", "name").include("user", u => u.select("id", "name")).include("group", g => g.select("id", "name")).all();
    for (const c of contacts) connect(root, add({ id: "owner:" + c.id, kind: "owner", label: ownerOf(c).name }), "owned_by");
  }

  const serviceKey = (key: string) => "service:" + key;
  async function ports() {
    if (!services || (!all && q.view !== "services" && q.view !== "routes")) return;
    const routes = q.view === "routes";
    if (routes && (!endpoints || !q.serviceId || at)) throw sayError(404, "inventory.routeMissing");
    const rows = await db.rows(sql`SELECT s.id, s.name, s.port, s.transport FROM "InventoryService" s ${serviceHistory}
      WHERE s."assetId" = ${id} AND ${activeService} ${routes ? sql`AND s.id = ${q.serviceId}` : sql``}
      ORDER BY s.transport, s.port ${routes ? sql`LIMIT 1` : page}`, { id: "text", port: "int", transport: "text", name: "text" });
    const ports = take("services", rows);
    for (const s of ports) connect(root, add({ id: serviceKey(s.id), kind: "service", serviceId: s.id,
      label: s.port + " / " + (s.name || s.transport).toUpperCase(), detail: s.transport }), "runs");
    if (routes) {
      if (!ports.length) throw sayError(404, "inventory.routeMissing");
      const items = await db.rows(sql`SELECT e.id, e.path, e.method, e.host FROM "InventoryEndpoint" e
        WHERE e."serviceId" = ${q.serviceId} AND e.method <> '' AND e.data->>'routeState' = 'observed'
        ORDER BY e.host, e.path, e.kind, e.method ${page}`, { id: "text", path: "text", method: "text", host: "text" });
      for (const e of take("routes", items)) connect(serviceKey(q.serviceId!), add({ id: "route:" + e.id, kind: "route", label: e.method + " " + e.path, detail: e.host }), "serves");
    } else if (ports.length && endpoints && second && !at) {
      const apis = await db.rows(sql`SELECT e."serviceId" AS id, count(*)::int AS n, min(e.host) AS host, max(e.host) AS last
        FROM "InventoryEndpoint" e WHERE e."serviceId" = ANY(${ports.map(s => s.id)}::text[])
        AND e.method <> '' AND e.data->>'routeState' = 'observed' GROUP BY 1 ORDER BY 1`, { id: "text", n: "int", host: "text", last: "text" });
      for (const a of apis) connect(serviceKey(a.id), add({ id: "api:" + a.id, kind: "api", label: (a.host === a.last && a.host) || asset.key, serviceId: a.id, count: a.n }), "serves");
    }
  }

  async function certificates() {
    if (!all && q.view !== "certificates" && q.view !== "shared") return;
    const shared = q.view === "shared";
    if (shared && !q.certificateId) throw sayError(404, "missing.asset");
    const rows = await db.rows(sql`SELECT c.id, c.subject, c.names[1] AS name, c."sha256", r."serviceId" AS service
      FROM "InventoryCertificateUse" r JOIN "InventoryCertificate" c ON c.id = r."certificateId"
      WHERE r."assetId" = ${id} AND ${activeLink} AND c."customerId" IS NOT DISTINCT FROM ${customerId}::text
      ${shared ? sql`AND c.id = ${q.certificateId}` : sql``}
      ORDER BY c.id, r.id ${shared ? sql`LIMIT 1` : page}`, { id: "text", subject: "text", name: "text?", sha256: "text", service: "text?" });
    for (const c of take("certificates", rows)) {
      const key = add({ id: "cert:" + c.id, certificateId: c.id, kind: "certificate", label: c.name || c.subject || c.sha256, detail: c.sha256 });
      const s = c.service && serviceKey(c.service);
      connect(all && second && s && nodes.has(s) ? s : root, key, "presents");
    }
    if (shared) {
      if (!rows.length) throw sayError(404, "missing.asset");
      const peers = await db.rows(sql`SELECT DISTINCT ${columns} FROM "InventoryCertificateUse" r
        JOIN ${visible} ON "InventoryAsset".id = r."assetId" WHERE r."certificateId" = ${q.certificateId}
        AND r."assetId" <> ${id} AND ${activeLink} ORDER BY 1 ${page}`, fields);
      for (const p of take("shared", peers)) connect(addAsset(p), "cert:" + q.certificateId, "presents");
    }
  }

  async function findings() {
    if (at || (!all && q.view !== "findings")) return;
    const rows = await db.rows(sql`SELECT f.id, f.title, f.severity, f.state, l."serviceId" AS service FROM "InventoryFinding" l
      JOIN (SELECT id, title, severity, state FROM ${only("Finding", await findingScope(user))}) f ON f.id = l."findingId"
      WHERE l."assetId" = ${id} ORDER BY CASE f.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, f.id, l.id ${page}`,
      { id: "text", title: "text", severity: "text", state: "text", service: "text?" });
    for (const f of take("findings", rows)) {
      const s = f.service && serviceKey(f.service);
      connect(add({ id: "finding:" + f.id, findingId: f.id, kind: "finding", label: f.title, severity: f.severity, state: f.state }),
        all && second && s && nodes.has(s) ? s : root, "affects");
    }
  }
  await Promise.all([relations(), ports()]);
  await Promise.all([certificates(), findings()]);
  return {
    root, customer: customerId ?? "own", direction: q.direction, view: q.view, page: q.page, at: q.at ?? null,
    nodes: [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...edges.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.kind.localeCompare(b.kind)),
    nextPage: more.size ? q.page + 1 : null, more: [...more].sort(),
  };
}
export type AssetGraphData = Awaited<ReturnType<typeof assetGraph>>;
