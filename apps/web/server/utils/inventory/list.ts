import { ENVIRONMENT_FIELD, countryNames, parseNetwork, providerName, readRules, typePolicy, type AssetType, type Exposure, type SourceKind } from "@flawtrail/core/inventory";
import { asIs, only, sql, type Sql } from "@flawtrail/db";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import type { z } from "zod";
import type { SessionUser } from "../auth";
import type { Filters, ListRules, SORTS, listSchema } from "../inventory";
import { calledIn } from "./facets";
import { imagesFor } from "./images";
import { roomIn } from "./tree";
import { assetsFor } from "./where";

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
  /** The screenshot that stands for it, as this person may see it, and how many there are. */
  image: { id: string; copy: string; count: number } | null;
  /** A domain: where it leads now. */
  leadsTo: { value: string; provider: string }[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  /** Nobody has seen it for longer than the settings allow. */
  stale: boolean;
  state: string;
  fields: Record<string, unknown>;
}

type Sort = (typeof SORTS)[number];
const ORDER: Record<Exclude<Sort, "owner" | "screenshot" | "ports" | "system" | "country">, { by: string; dir: "asc" | "desc" }> = {
  seen: { by: `"lastSeenAt"`, dir: "desc" },
  first: { by: `"firstSeenAt"`, dir: "desc" },
  address: { by: `COALESCE("ipKey", 'x' || key)`, dir: "asc" },
  hostname: { by: `NULLIF(lower(hostname), '')`, dir: "asc" },
  exposure: { by: `array_position(ARRAY['exposed','restricted','internal','unknown'], exposure)`, dir: "asc" },
  environment: { by: `NULLIF(environment, '')`, dir: "asc" },
  provider: { by: `NULLIF(provider || ' ' || region, ' ')`, dir: "asc" },
  region: { by: `NULLIF(region, '')`, dir: "asc" },
  asn: { by: "asn", dir: "asc" },
  os: { by: `NULLIF(lower(os), '')`, dir: "asc" },
};

/** By what somebody sees: the order would tell the rest. */
function orderOf(user: SessionUser, sort: Sort, seen: ListRules, language: string): { by: string; dir: "asc" | "desc"; join: Sql } {
  const none = asIs("");
  if (sort === "environment" && !seen.fields.has(ENVIRONMENT_FIELD)) return { ...ORDER.seen, join: none };
  // What is counted or looked up is so for all of them together: asked for one asset at a time, a large inventory takes seconds.
  if (sort === "screenshot") {
    // Those with the newest first.
    const rows = sql`SELECT "assetId", max(COALESCE("capturedAt", "createdAt")) AS at FROM ${only("InventoryImage", imagesFor(user))} GROUP BY 1`;
    return { by: "picture.at", dir: "desc", join: sql`LEFT JOIN (${rows}) picture ON picture."assetId" = "InventoryAsset".id` };
  }
  if (sort === "ports") return { by: "open.n", dir: "desc", join: sql`LEFT JOIN (SELECT "assetId", count(*) AS n FROM "InventoryService" WHERE state = 'open' GROUP BY 1) open ON open."assetId" = "InventoryAsset".id` };
  if (sort === "system") {
    const rows = sql`SELECT id AS of, lower(name) AS called FROM ${only("System", systemScope(user.inventory?.through ?? user))}`;
    return { by: "belongs.called", dir: "asc", join: sql`LEFT JOIN (${rows}) belongs ON belongs.of = "InventoryAsset"."systemId"` };
  }
  if (sort === "country") {
    // By what it is called in the language of whoever reads it.
    const { codes, names } = countryNames(language);
    return { by: `COALESCE(land.called, NULLIF(lower(country), ''))`, dir: "asc", join: sql`LEFT JOIN unnest(${codes}::text[], ${names}::text[]) land(code, called) ON land.code = upper(country)` };
  }
  if (sort !== "owner") return { ...ORDER[sort], join: none };
  const owners = ownersSeen(seen);
  if (!owners.length) return { ...ORDER.seen, join: none };
  // The first one of each asset.
  return {
    by: "lower(owner.name)",
    dir: "asc",
    join: sql`LEFT JOIN (SELECT DISTINCT ON (c."assetId") c."assetId", COALESCE(u.name, g.name, c.name) AS name FROM "InventoryContact" c LEFT JOIN "User" u ON u.id = c."userId" LEFT JOIN "Group" g ON g.id = c."groupId"
      WHERE c.field = ANY(${owners}::text[]) ORDER BY c."assetId", c.field, c."order") owner ON owner."assetId" = "InventoryAsset".id`,
  };
}

export async function listAssets(user: SessionUser, customerId: string | null, q: z.output<typeof listSchema>, o: { seen?: ListRules; /** For what is in the order of the alphabet. */ language?: string } = {}) {
  const seen = o.seen ?? (await listRules(user, customerId));
  const where = await assetsFor(user, customerId, q, seen);
  const order = orderOf(user, q.sort, seen, o.language ?? "en");
  const dir = asIs(`${q.dir ?? order.dir} NULLS LAST`);
  const [ids, total, called] = await Promise.all([
    // The key makes the order the same every time, so nothing is on two pages.
    db.rows(sql`SELECT "InventoryAsset".id FROM ${rare(q) ? sql`(SELECT * FROM ${only("InventoryAsset", where)} OFFSET 0) "InventoryAsset"` : only("InventoryAsset", where)} ${order.join} ORDER BY ${asIs(order.by)} ${dir}, COALESCE("ipKey", key), id LIMIT ${q.per} OFFSET ${(q.page - 1) * q.per}`, { id: "text" }),
    db.rows(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE type = 'ip')::int AS ips FROM ${only("InventoryAsset", where)}`, { n: "int", ips: "int" }),
    calledIn(user, q, seen),
  ]);
  const net = q.net ? parseNetwork(q.net) : null;
  return { items: await rowsOf(user, customerId, ids.map((r) => r.id), seen), total: total[0]!.n, ips: total[0]!.ips, room: net ? roomIn(net) : null, /** What the chosen people, systems and sources are called. */ called };
}
/**
 * What few have, and those often at the end of the order: no owner, or changed lately. PostgreSQL would go through all of them in
 * order, to stop at the first fifty, and look every one of them up. With OFFSET 0 it finds them first, and puts them in order after that.
 */
const rare = (f: Filters) => !!f.changed || !!f.owner?.includes("none") || /:none|changed:/i.test(f.q ?? "");
export async function countAssets(user: SessionUser, customerId: string | null, f: Filters, seen: ListRules): Promise<number> {
  const rows = await db.rows(sql`SELECT count(*)::int AS n FROM ${only("InventoryAsset", await assetsFor(user, customerId, f, seen))}`, { n: "int" });
  return rows[0]!.n;
}

/** Rows for a list, in the order of these ids, which were found with inventoryScope. */
async function rowsOf(user: SessionUser, customerId: string | null, ids: string[], { fields }: ListRules): Promise<AssetRow[]> {
  if (!ids.length) return [];
  const [policy, assets, ports, leads, exposures, images, sources] = await Promise.all([
    inventoryPolicy(db, customerId),
    db.InventoryAsset.where((a) => a.id.in(ids))
      .select("id", "type", "key", "name", "hostname", "exposure", "exposedVia", "environment", "provider", "region", "asn", "asnName", "country", "os", "tags", "inheritedTags", "firstSeenAt", "lastSeenAt", "state", "fields", "winners")
      .include("system", (s) => s.where(systemScope(user.inventory?.through ?? user)).select("id", "key", "name"))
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
    // The main one, or the newest.
    db.rows(
      sql`SELECT DISTINCT ON ("assetId") "assetId" AS "assetId", id, COALESCE("redactedId", '') AS copy, count(*) OVER (PARTITION BY "assetId")::int AS n FROM "InventoryImage"
        WHERE "assetId" = ANY(${ids}::text[]) AND (${!user.outside} OR visibility = 'shared') ORDER BY "assetId", "primary" DESC, COALESCE("capturedAt", "createdAt") DESC, id`,
      { assetId: "text", id: "text", copy: "text", n: "int" },
    ),
    sourceNames(user),
  ]);
  const pictures = new Map(images.map((i) => [i.assetId, { id: i.id, copy: i.copy, count: i.n }]));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const open = new Map(ports.map((p) => [p.id, p.n]));
  return ids.flatMap((id) => {
    const a = byId.get(id);
    if (!a) return [];
    // Whoever is responsible comes before the team.
    const who = [...a.contacts].sort((x, y) => OWNERS.indexOf(x.field) - OWNERS.indexOf(y.field)).filter((c) => fields.has(c.field));
    const first = who[0];
    const { contacts: _, winners: _w, exposedVia, ...rest } = a;
    const why = exposures.find((e) => e.assetId === id && e.level === a.exposure && e.via === exposedVia);
    return [{
      ...rest,
      type: a.type as AssetType,
      exposure: a.exposure as Exposure,
      why: why ? { how: why.how, via: why.via, source: sources.get(why.sourceId)?.name ?? "", observedAt: why.observedAt.toISOString() } : null,
      environment: fields.has(ENVIRONMENT_FIELD) ? a.environment : "",
      // Without those in the archive, and those that aren't for them.
      fields: Object.fromEntries(Object.entries(a.fields as object).filter(([k]) => fields.has(k))),
      system: a.system ?? null,
      owner: first ? ownerOf(first) : null,
      owners: who.filter((c) => c.field === first?.field).length,
      ownerFrom: sources.get(first?.sourceId ?? "")?.name ?? "",
      ports: open.get(id) ?? 0,
      image: pictures.get(id) ?? null,
      leadsTo: leads.filter((l) => l.id === id).map((l) => ({ value: l.value, provider: l.provider && providerName(l.provider) })),
      firstSeenAt: a.firstSeenAt?.toISOString() ?? null,
      lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
      stale: isOld(a.lastSeenAt, typePolicy(policy, a.type as AssetType).staleDays),
    }];
  });
}
export const ownerOf = (c: { name: string; user: { id: string; name: string } | null; group: { id: string; name: string } | null }): OwnerOf =>
  c.user ? { ...c.user, kind: "human" } : c.group ? { ...c.group, kind: "group" } : { id: "", name: c.name, kind: "" };

/** 0 days: never. */
export const isOld = (at: Date | null, days: number): boolean => !!at && days > 0 && Date.now() - at.getTime() > days * 86_400_000;

/** What the sources are called, after how many days what they said is old, and which fields are theirs, for those who may know where something comes from. */
export async function sourceNames(user: SessionUser): Promise<Map<string, { id: string; name: string; kind: string; staleDays: number; leads: string[] }>> {
  if (user.outside) return new Map();
  return new Map((await db.InventorySource.select("id", "name", "kind", "rules").all()).map(({ rules, ...s }) => { const { staleDays, leads } = readRules(rules, s.kind as SourceKind); return [s.id, { ...s, staleDays, leads }]; }));
}
