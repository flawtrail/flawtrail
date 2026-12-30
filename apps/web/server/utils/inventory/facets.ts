import { ENVIRONMENT_FIELD, EXPOSURES, countriesCalled, isWho, providerName, serviceName, servicesLike, type AssetField } from "@flawtrail/core/inventory";
import { and, asIs, contains, only, sql, type Sql, type Where } from "@flawtrail/db";
import { loadedLanguages } from "@flawtrail/i18n";
import type { SessionUser } from "../auth";
import { OWNERS, listRules, ownersSeen, type Filters, type ListRules } from "../inventory";
import { assetsFor, servicesFor } from "./where";

// What there is to filter by, one filter at a time: its values with how many assets have each, within everything else that
// is chosen. Each is one look through the inventory, so none of it is asked for before somebody opens that filter.

/** The filters whose values are counted. The others have the same few everywhere, and the page knows them. */
export const FACETS = ["exposure", "tag", "owner", "environment", "system", "port", "service", "software", "os", "hosting", "regions", "country", "asn", "source"] as const;
export type Facet = (typeof FACETS)[number];
export interface FacetValue {
  /** As it is in the filter. */
  value: string;
  label: string;
  /** How many assets have it. */
  count: number;
  /** Tags: how many have it themselves, not from the network they are in. */
  own?: number;
}
export interface FacetPage {
  items: FacetValue[];
  /** There are more than these. Whoever looks for one of them writes a part of it. */
  more: boolean;
}
const MOST = 100;

/** Columns of the asset itself: one look, and the same value is in it as in the filter. */
const COLUMN = { os: "os", hosting: "provider", regions: "region", country: "country", environment: "environment" } as const;

/** The values of one filter, the most usual first. `like`: a part of what they are called. `field`: a field of an administrator's own. */
export async function facetOf(user: SessionUser, customerId: string | null, of: Facet | { field: string }, f: Filters, { like = "", most = MOST, seen }: { like?: string; most?: number; seen?: ListRules } = {}): Promise<FacetPage> {
  const rules = seen ?? (await listRules(user, customerId));
  const field = typeof of === "object" ? rules.fields.get(of.field) : undefined;
  if (typeof of === "object" && !field?.filterable) return { items: [], more: false };
  const rest = typeof of === "object" ? { ...f, fields: withoutField(f.fields, of.field) } : { ...f, [of]: undefined };
  const from = only("InventoryAsset", await assetsFor(user, customerId, rest, rules));
  const services = only("InventoryService", await servicesFor(rest, rules));
  const values = await (field ? ofField(from, field, like, most) : counted(user, from, services, of as Facet, rules, like, most));
  return { items: values.slice(0, most), more: values.length > most };
}

async function counted(user: SessionUser, from: Sql, services: Sql, of: Facet, seen: ListRules, like: string, most: number): Promise<FacetValue[]> {
  const some = `%${like.replace(/[\\%_]/g, "\\$&")}%`;
  const limit = sql`ORDER BY n DESC, 1 LIMIT ${most + 1}`;
  switch (of) {
    case "exposure": {
      const n = new Map((await db.rows(sql`SELECT exposure AS value, count(*)::int AS n FROM ${from} GROUP BY 1`, { value: "text", n: "int" })).map((r) => [r.value, r.n]));
      return EXPOSURES.map((e) => ({ value: e, label: "", count: n.get(e) ?? 0 }));
    }
    case "tag":
      // Whole lists first: many assets have the same, and then there is little to take apart.
      return (
        await db.rows(
          sql`SELECT t.tag, sum(n)::int AS n, (sum(n) FILTER (WHERE t.tag = ANY(tags)))::int AS own FROM (SELECT tags, "inheritedTags" AS more, count(*) AS n FROM ${from} GROUP BY 1, 2) x
            CROSS JOIN LATERAL (SELECT DISTINCT unnest(tags || more) AS tag) t WHERE t.tag ILIKE ${some} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${most + 1}`,
          { tag: "text", n: "int", own: "int?" },
        )
      ).map((r) => ({ value: plain(r.tag), label: r.tag, count: r.n, own: r.own ?? 0 }));
    case "owner":
      return people(from, ownersSeen(seen), like, most);
    case "system": {
      const n = new Map((await db.rows(sql`SELECT "systemId" AS value, count(*)::int AS n FROM ${from} WHERE "systemId" IS NOT NULL GROUP BY 1`, { value: "text", n: "int" })).map((r) => [r.value, r.n]));
      const systems = await db.System.where(systemScope(user.inventory?.through ?? user)).where((s) => and(s.id.in([...n.keys()]), contains(s.name, like))).select("id", "name").all();
      return systems.map((s) => ({ value: s.id, label: s.name, count: n.get(s.id)! })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    }
    case "asn":
      return (await db.rows(sql`SELECT asn::bigint::text AS value, max("asnName") AS name, count(*)::int AS n FROM ${from} WHERE asn IS NOT NULL AND ('AS' || asn::bigint || ' ' || "asnName") ILIKE ${some} GROUP BY 1 ${limit}`, { value: "text", name: "text", n: "int" })).map((r) => ({ value: r.value, label: `AS${r.value} ${r.name}`.trim(), count: r.n }));
    case "port":
      // A port is on an asset once, so this counts assets.
      return (
        await db.rows(sql`SELECT s.port || '/' || s.transport AS value, count(*)::int AS n FROM ${from} JOIN (SELECT * FROM ${services}) s ON s."assetId" = "InventoryAsset".id WHERE s.port::text LIKE ${`${like.replace(/\D/g, "")}%`} GROUP BY 1 ${limit}`, { value: "text", n: "int" })
      ).map((r) => ({ value: r.value, label: r.value, count: r.n }));
    case "service": {
      // DNS is dns in one scanner and domain in another.
      const rows = await db.rows(sql`SELECT value, count(*)::int AS n FROM (SELECT DISTINCT s."assetId", lower(s.name) AS value FROM ${from} JOIN (SELECT * FROM ${services}) s ON s."assetId" = "InventoryAsset".id WHERE s.name <> '' AND (s.name ILIKE ${some} OR lower(s.name) = ANY(${servicesLike(like)}::text[]))) x GROUP BY 1 ORDER BY 2 DESC LIMIT 1000`, { value: "text", n: "int" });
      const by = new Map<string, FacetValue & { count: number }>();
      for (const r of rows) {
        const name = serviceName(r.value);
        const one = by.get(name) ?? { value: plain(name), label: name, count: 0 };
        by.set(name, { ...one, count: one.count + r.n });
      }
      return [...by.values()].filter((v) => v.label.toLowerCase().includes(like.toLowerCase())).sort((a, b) => b.count - a.count).slice(0, most + 1);
    }
    case "software": {
      // Somebody who writes "nginx 1" wants to choose a version.
      const versions = /\d/.test(like);
      const what = versions ? sql`trim(product || ' ' || version)` : sql`product`;
      return (
        await db.rows(sql`SELECT value, count(*)::int AS n FROM (SELECT DISTINCT s."assetId", ${what} AS value FROM ${from} JOIN (SELECT * FROM ${services}) s ON s."assetId" = "InventoryAsset".id WHERE product <> '' AND ${what} ILIKE ${some}) x GROUP BY 1 ${limit}`, { value: "text", n: "int" })
      ).map((r) => ({ value: plain(r.value), label: r.value, count: r.n }));
    }
    case "source": {
      if (user.outside) return [];
      const names = new Map((await db.InventorySource.where((s) => contains(s.name, like)).select("id", "name").all()).map((s) => [s.id, s.name]));
      const rows = await db.rows(sql`SELECT s.id, sum(n)::int AS n FROM (SELECT sources, count(*) AS n FROM ${from} GROUP BY 1) x CROSS JOIN LATERAL unnest(sources) AS s(id) GROUP BY 1 ORDER BY 2 DESC, 1`, { id: "text", n: "int" });
      return rows.flatMap((r) => (names.has(r.id) ? [{ value: r.id, label: names.get(r.id)!, count: r.n }] : []));
    }
    default: {
      if (of === "environment" && !seen.fields.has(ENVIRONMENT_FIELD)) return [];
      const column = asIs(COLUMN[of]);
      const rows = await db.rows(sql`SELECT ${column} AS value, count(*)::int AS n FROM ${from} WHERE ${column} <> '' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${of === "hosting" || !like ? 1000 : 20_000}`, { value: "text", n: "int" });
      const named = rows.map((r) => ({ value: plain(r.value), label: of === "hosting" ? providerName(r.value) : r.value, count: r.n }));
      const countries = of === "country" ? countriesCalled(like, loadedLanguages()) : [];
      return named.filter((v) => v.label.toLowerCase().includes(like.toLowerCase()) || countries.includes(v.value)).slice(0, most + 1);
    }
  }
}

/**
 * What the chosen values are called that are ids: people, groups, systems and sources. The page says "Owner is Kari", and knows
 * only an id. Somebody from outside gets the names that they can see on an asset anyway.
 */
export async function calledIn(user: SessionUser, f: Filters, seen: ListRules): Promise<Record<string, string>> {
  const plainOf = (values: readonly string[] = []) => values.map((v) => v.replace(/^!/, ""));
  const people = [...plainOf(f.owner), ...Object.entries(fieldsOf(f.fields)).flatMap(([key, values]) => (isWho(seen.fields.get(key)?.type ?? "") && Array.isArray(values) ? plainOf(values.map(String)) : []))];
  const ids = (kind: string) => people.flatMap((v) => (v.startsWith(`${kind}:`) ? [v.slice(kind.length + 1)] : []));
  const [users, groups, systems, sources] = [ids("user"), ids("group"), plainOf(f.system), user.outside ? [] : plainOf(f.source)];
  const theirs: Where<"InventoryContact"> = (c) => c.asset.some(inventoryScope(user));
  const [u, g, s, from] = await Promise.all([
    users.length ? db.InventoryContact.where(theirs).where((c) => and(c.userId.in(users), c.field.in([...seen.fields.keys()]))).distinct("userId").select("userId").include("user", (x) => x.select("name")).all() : [],
    groups.length ? db.InventoryContact.where(theirs).where((c) => and(c.groupId.in(groups), c.field.in([...seen.fields.keys()]))).distinct("groupId").select("groupId").include("group", (x) => x.select("name")).all() : [],
    systems.length ? db.System.where(systemScope(user.inventory?.through ?? user)).where((x) => x.id.in(systems)).select("id", "name").all() : [],
    sources.length ? db.InventorySource.where((x) => x.id.in(sources)).select("id", "name").all() : [],
  ]);
  return Object.fromEntries([...u.map((c) => [`user:${c.userId}`, c.user?.name ?? ""]), ...g.map((c) => [`group:${c.groupId}`, c.group?.name ?? ""]), ...s.map((x) => [x.id, x.name]), ...from.map((x) => [x.id, x.name])]);
}

/** Who is in these fields, once each however many of the fields they are in. */
async function people(from: Sql, fields: string[], like: string, most: number): Promise<FacetValue[]> {
  if (!fields.length) return [];
  const some = `%${like.replace(/[\\%_]/g, "\\$&")}%`;
  // An asset has somebody in one field once. With two fields the same one can be in both.
  const rows = fields.length > 1 ? sql`SELECT DISTINCT c."assetId", c."userId", c."groupId", c.name` : sql`SELECT c."userId", c."groupId", c.name`;
  // Who is meant, before looking where they are.
  const meant = like ? sql`AND CASE WHEN c."userId" IS NOT NULL THEN c."userId" IN (SELECT id FROM "User" WHERE name ILIKE ${some}) WHEN c."groupId" IS NOT NULL THEN c."groupId" IN (SELECT id FROM "Group" WHERE name ILIKE ${some}) ELSE c.name ILIKE ${some} END` : asIs("");
  const all = await db.rows(
    sql`SELECT CASE WHEN x."userId" IS NOT NULL THEN 'user:' || x."userId" WHEN x."groupId" IS NOT NULL THEN 'group:' || x."groupId" ELSE 'name:' || x.name END AS value, COALESCE(u.name, g.name, x.name) AS label, n FROM
      (SELECT "userId", "groupId", name, count(*)::int AS n FROM (${rows} FROM ${from} JOIN "InventoryContact" c ON c."assetId" = "InventoryAsset".id AND c.field = ANY(${fields}::text[]) ${meant}) y GROUP BY 1, 2, 3) x
      LEFT JOIN "User" u ON u.id = x."userId" LEFT JOIN "Group" g ON g.id = x."groupId" ORDER BY n DESC, 2 LIMIT ${most + 1}`,
    { value: "text", label: "text", n: "int" },
  );
  return all.map((r) => ({ value: r.value, label: r.label, count: r.n }));
}

/** The values of a field of an administrator's own. */
async function ofField(from: Sql, field: AssetField, like: string, most: number): Promise<FacetValue[]> {
  if (isWho(field.type)) return people(from, [field.key], like, most);
  const rows = await db.rows(
    sql`SELECT v.value, sum(n)::int AS n FROM (SELECT fields -> ${field.key}::text AS said, count(*) AS n FROM ${from} WHERE fields ? ${field.key}::text GROUP BY 1) x
      CROSS JOIN LATERAL jsonb_array_elements_text(CASE jsonb_typeof(said) WHEN 'array' THEN said ELSE jsonb_build_array(said) END) v(value) WHERE v.value ILIKE ${`%${like.replace(/[\\%_]/g, "\\$&")}%`} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${most + 1}`,
    { value: "text", n: "int" },
  );
  return rows.map((r) => ({ value: plain(r.value), label: r.value, count: r.n }));
}
function fieldsOf(raw: string | undefined): Record<string, unknown> {
  try {
    return { ...(JSON.parse(raw ?? "{}") as object | null) };
  } catch {
    return {};
  }
}
const withoutField = (raw: string | undefined, key: string) => JSON.stringify(Object.fromEntries(Object.entries(fieldsOf(raw)).filter(([k]) => k !== key)));
/** One that begins with ! itself: without this it would mean the others. */
const plain = (v: string) => v.replace(/^!/, "%21");
