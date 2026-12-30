import { OWNER_FIELD, TEAM_FIELD, parseNetwork, providerName, type AssetType, type Exposure } from "@flawtrail/core/inventory";
import { and, asIs, only, sql, type Where } from "@flawtrail/db";
import type { z } from "zod";
import type { SessionUser } from "../auth";
import type { Filters, SORTS, listSchema } from "../inventory";
import { roomIn } from "./tree";

export interface OwnerOf {
  id: string;
  name: string;
  /** human | group, or "" for a name that nobody here has. */
  kind: "human" | "group" | "";
}
export interface AssetRow {
  id: string;
  type: AssetType;
  key: string;
  name: string;
  hostname: string;
  exposure: Exposure;
  /** How it is known where it can be reached from: the newest that says so. */
  why: { how: string; via: string; source: string; observedAt: string } | null;
  owner: OwnerOf | null;
  owners: number;
  /** ServiceNow: which source the owner comes from. Only for those who work here. */
  ownerFrom: string;
  environment: string;
  provider: string;
  region: string;
  asn: number | null;
  asnName: string;
  country: string;
  os: string;
  tags: string[];
  inheritedTags: string[];
  system: { id: string; key: string; name: string } | null;
  ports: number;
  /** A domain: where it leads now. */
  leadsTo: { value: string; provider: string }[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  state: string;
  fields: Record<string, unknown>;
}

const ORDER: Record<(typeof SORTS)[number], { by: string; dir: "asc" | "desc" }> = {
  seen: { by: `"lastSeenAt"`, dir: "desc" },
  first: { by: `"firstSeenAt"`, dir: "desc" },
  address: { by: `COALESCE("ipKey", 'x' || key)`, dir: "asc" },
  hostname: { by: `NULLIF(lower(hostname), '')`, dir: "asc" },
  exposure: { by: `array_position(ARRAY['exposed','restricted','internal','unknown'], exposure)`, dir: "asc" },
  owner: { by: `(SELECT lower(COALESCE(u.name, g.name, c.name)) FROM "InventoryContact" c LEFT JOIN "User" u ON u.id = c."userId" LEFT JOIN "Group" g ON g.id = c."groupId" WHERE c."assetId" = "InventoryAsset".id AND c.field IN ('${OWNER_FIELD}', '${TEAM_FIELD}') ORDER BY c.field, c."order" LIMIT 1)`, dir: "asc" },
  environment: { by: `NULLIF(environment, '')`, dir: "asc" },
  provider: { by: `NULLIF(provider || ' ' || region, ' ')`, dir: "asc" },
};

export async function listAssets(user: SessionUser, customerId: string | null, q: z.output<typeof listSchema>) {
  const where: Where<"InventoryAsset"> = (a) => and(inventoryScope(user)(a), assetsWhere(customerId, q)(a));
  const order = ORDER[q.sort];
  const dir = asIs(`${q.dir ?? order.dir} NULLS LAST`);
  const [ids, total] = await Promise.all([
    // The key makes the order the same every time, so nothing is on two pages.
    db.rows(sql`SELECT id FROM ${only("InventoryAsset", where)} ORDER BY ${asIs(order.by)} ${dir}, COALESCE("ipKey", key), id LIMIT ${q.per} OFFSET ${(q.page - 1) * q.per}`, { id: "text" }),
    db.rows(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE type = 'ip')::int AS ips FROM ${only("InventoryAsset", where)}`, { n: "int", ips: "int" }),
  ]);
  const net = q.net ? parseNetwork(q.net) : null;
  return { items: await rowsOf(user, ids.map((r) => r.id)), total: total[0]!.n, ips: total[0]!.ips, room: net ? roomIn(net) : null };
}
export async function countAssets(user: SessionUser, customerId: string | null, f: Filters): Promise<number> {
  const rows = await db.rows(sql`SELECT count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), assetsWhere(customerId, f)(a)))}`, { n: "int" });
  return rows[0]!.n;
}

/** Rows for a list, in the order of these ids, which were found with inventoryScope. */
export async function rowsOf(user: SessionUser, ids: string[]): Promise<AssetRow[]> {
  if (!ids.length) return [];
  const [assets, ports, leads, exposures, sources] = await Promise.all([
    db.InventoryAsset.where((a) => a.id.in(ids))
      .select("id", "type", "key", "name", "hostname", "exposure", "exposedVia", "environment", "provider", "region", "asn", "asnName", "country", "os", "tags", "inheritedTags", "firstSeenAt", "lastSeenAt", "state", "fields", "winners")
      .include("system", (s) => s.where(systemScope(user)).select("id", "key", "name"))
      .include("contacts", (c) => c.where((x) => x.field.in(OWNERS)).orderBy((x) => x.order.asc()).select("field", "name", "sourceId").include("user", (u) => u.select("id", "name")).include("group", (g) => g.select("id", "name")))
      .all(),
    db.rows(sql`SELECT "assetId" AS id, count(*)::int AS n FROM "InventoryService" WHERE "assetId" = ANY(${ids}::text[]) AND state = 'open' GROUP BY 1`, { id: "text", n: "int" }),
    db.rows(
      sql`SELECT d."assetId" AS id, d.value, COALESCE(max(t.provider), '') AS provider FROM "InventoryDns" d
        LEFT JOIN "InventoryRelation" r ON r."fromId" = d."assetId" AND r.kind = 'resolves_to' LEFT JOIN "InventoryAsset" t ON t.id = r."toId" AND t.key = d.value
        WHERE d."assetId" = ANY(${ids}::text[]) AND d.type IN ('A', 'AAAA', 'CNAME') AND d."endedAt" IS NULL GROUP BY 1, 2 ORDER BY 2`,
      { id: "text", value: "text", provider: "text" },
    ),
    db.InventoryExposure.where((e) => e.assetId.in(ids)).orderBy((e) => e.observedAt.desc()).select("assetId", "level", "how", "via", "sourceId", "observedAt").all(),
    sourceNames(user),
  ]);
  const shared = user.outside ? await sharedFields() : null;
  const byId = new Map(assets.map((a) => [a.id, a]));
  const open = new Map(ports.map((p) => [p.id, p.n]));
  return ids.flatMap((id) => {
    const a = byId.get(id);
    if (!a) return [];
    // Whoever is responsible comes before the team.
    const who = [...a.contacts].sort((x, y) => OWNERS.indexOf(x.field) - OWNERS.indexOf(y.field)).filter((c) => !shared || shared.has(c.field));
    const first = who[0];
    const { contacts: _, winners: _w, exposedVia, ...rest } = a;
    const why = exposures.find((e) => e.assetId === id && e.level === a.exposure && e.via === exposedVia);
    return [{
      ...rest,
      type: a.type as AssetType,
      exposure: a.exposure as Exposure,
      why: why ? { how: why.how, via: why.via, source: sources.get(why.sourceId)?.name ?? "", observedAt: why.observedAt.toISOString() } : null,
      fields: shared ? Object.fromEntries(Object.entries(a.fields as object).filter(([k]) => shared.has(k))) : (a.fields as Record<string, unknown>),
      system: a.system ?? null,
      owner: first ? ownerOf(first) : null,
      owners: who.filter((c) => c.field === first?.field).length,
      ownerFrom: sources.get(first?.sourceId ?? "")?.name ?? "",
      ports: open.get(id) ?? 0,
      leadsTo: leads.filter((l) => l.id === id).map((l) => ({ value: l.value, provider: l.provider && providerName(l.provider) })),
      firstSeenAt: a.firstSeenAt?.toISOString() ?? null,
      lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
    }];
  });
}
export const ownerOf = (c: { name: string; user: { id: string; name: string } | null; group: { id: string; name: string } | null }): OwnerOf =>
  c.user ? { ...c.user, kind: "human" } : c.group ? { ...c.group, kind: "group" } : { id: "", name: c.name, kind: "" };

/** What the sources are called, for those who may know where something comes from. A person's own word isn't a source there. */
export async function sourceNames(user: SessionUser): Promise<Map<string, { id: string; name: string; kind: string }>> {
  if (user.outside) return new Map();
  return new Map((await db.InventorySource.select("id", "name", "kind").all()).map((s) => [s.id, s]));
}
/** The fields that those outside the team see too. */
export async function sharedFields(): Promise<Set<string>> {
  return new Set((await db.FieldDefinition.where({ entity: "asset", shared: true, archivedAt: null }).select("key").all()).map((f) => f.key));
}
