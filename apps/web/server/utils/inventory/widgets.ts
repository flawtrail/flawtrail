import { OWN_INVENTORY, hiddenTypes, type AssetType, type Exposure, type ProposalKind } from "@flawtrail/core/inventory";
import { and, asIs, everything, holds, joined, not, nothing, only, or, sql, there, type Condition, type On, type Sql, type Where } from "@flawtrail/db";
import { allPolicies } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";
import { changesOnPage } from "./changes";
import { countAssets, sourceNames } from "./list";
import { reviewable } from "./review";

// The asset inventory on the home page (../dashboard.ts): of all inventories together that somebody sees. A widget counts what
// the list behind it has, by the same rules. Whoever sees more than one inventory reads with each asset whose it is.

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const LIST = 5;

export interface Whose {
  /** Of a customer, or "own". */
  id: string;
  /** Empty for the organisation's own. */
  name: string;
}
export interface Inventories {
  /** Those in which this person sees something. */
  all: Whose[];
  /** Their assets, as the lists have them: without what was merged into another one and what the settings leave out. */
  assets: Where<"InventoryAsset">;
  /** Whatever belongs to one of them. */
  belongs: (row: Pick<On<"InventoryAsset">, "customerId">) => Condition;
}
export type OfInventories = { user: SessionUser; inventories: () => Promise<Inventories> };

export async function inventoriesOf(user: SessionUser): Promise<Inventories> {
  const scope = inventoryScope(user);
  // Whoever sees all of them sees whatever is there. For others it is what the few that they see belong to.
  const [has, customers, policies] = await Promise.all([
    seesAllAssets(user)
      ? db.rows(sql`SELECT id FROM "Customer" c WHERE EXISTS (SELECT 1 FROM "InventoryAsset" a WHERE a."customerId" = c.id) UNION ALL SELECT NULL WHERE EXISTS (SELECT 1 FROM "InventoryAsset" WHERE "customerId" IS NULL)`, { id: "text?" })
      : db.rows(sql`SELECT DISTINCT "customerId" AS id FROM ${only("InventoryAsset", scope)}`, { id: "text?" }),
    db.Customer.where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "name").all(),
    allPolicies(db),
  ]);
  const all = [{ id: OWN_INVENTORY, name: "" }, ...customers].filter((w) => has.some((h) => h.id === customerOf(w.id)) && inInventory(user, customerOf(w.id)));
  const belongs = ofThese(all.map((w) => w.id));
  // Most have the same types, or leave none out.
  const without = new Map<string, { ids: string[]; types: AssetType[] }>();
  for (const { id } of all) {
    const policy = policies.get(customerOf(id));
    const types = policy ? hiddenTypes(policy) : [];
    if (types.length) without.set(types.join(), { types, ids: [...(without.get(types.join())?.ids ?? []), id] });
  }
  const hidden = [...without.values()].map(({ ids, types }): Where<"InventoryAsset"> => (a) => not(and(ofThese(ids)(a), a.type.in(types))));
  return { all, belongs, assets: (a) => and(scope(a), belongs(a), a.mergedIntoId.isNull(), ...hidden.map((h) => h(a))) };
}
const customerOf = (id: string): string | null => (id === OWN_INVENTORY ? null : id);
const ofThese = (ids: readonly string[]) => {
  const customers = ids.filter((id) => id !== OWN_INVENTORY);
  return (row: Pick<On<"InventoryAsset">, "customerId">): Condition => or(customers.length ? row.customerId.in(customers) : nothing(), ids.includes(OWN_INVENTORY) ? row.customerId.isNull() : nothing());
};
const whose = ({ all }: Inventories, customerId: string | null): Whose => there(all.find((w) => customerOf(w.id) === customerId));
/** The only one there is, for a link to one list. */
const single = ({ all }: Inventories): string | null => (all.length === 1 ? all[0]!.id : null);

export interface AssetOnHome {
  id: string;
  type: AssetType;
  key: string;
  name: string;
  hostname: string;
  exposure: Exposure;
  /** Only for whoever sees more than one. */
  whose: Whose | null;
}
/** The assets with these ids, which were found within their reach. */
async function assetsHere(inventories: Inventories, ids: readonly string[]): Promise<Map<string, AssetOnHome>> {
  const rows = await db.InventoryAsset.where((a) => a.id.in([...new Set(ids)])).select("id", "type", "key", "name", "hostname", "exposure", "customerId").all();
  return new Map(rows.map(({ customerId, type, exposure, ...a }) => [a.id, { ...a, type: type as AssetType, exposure: exposure as Exposure, whose: single(inventories) ? null : whose(inventories, customerId) }]));
}

// ── What changed lately ──

const CHANGED_DAYS = 30;
const WINDOW = 300;
const FEW = 5000;
/** So many assets of one import. The others are in the history. */
const OF_ONE = 3;
/** What came together: an import, or one person or one source that did the same to many. */
const TOGETHER = sql`COALESCE("InventoryChange"."runId", concat_ws(' ', "InventoryChange"."byId", "InventoryChange"."sourceId", "InventoryChange".kind, "InventoryChange".what))`;
interface Changed { id: string; asset: string; at: Date; together: string }

/** The newest changes, from one moment back, without those of some imports. `few`: they see so few assets that what happened to those is found faster than which of all changes are theirs. */
async function changedBefore(inventories: Inventories, few: boolean, since: Date, before: Changed | undefined, without: readonly string[]): Promise<Changed[]> {
  const changes = only("InventoryChange", (c) => and(isChange(c), c.at.gte(since), before ? or(c.at.lt(before.at), and(c.at.eq(before.at), c.id.lt(before.id))) : everything()));
  const assets = only("InventoryAsset", inventories.assets);
  const columns = { id: "text", asset: "text", at: "date", together: "text" } as const;
  const newest = (from: Sql) => sql`SELECT "InventoryChange".id, "InventoryChange"."assetId" AS asset, "InventoryChange".at, ${TOGETHER} AS together FROM ${from} AND ${TOGETHER} <> ALL(${without}::text[])`;
  if (few) return db.rows(sql`WITH here AS MATERIALIZED (SELECT id FROM ${assets}) ${newest(sql`${changes} WHERE "InventoryChange"."assetId" IN (SELECT id FROM here)`)} ORDER BY 3 DESC, 1 DESC LIMIT ${WINDOW}`, columns);
  // The newest of each inventory. The customer is in the order as well, because of the index: for PostgreSQL "none" isn't one value.
  const of = (customer: Sql) => sql`(${newest(sql`${changes} JOIN ${assets} ON "InventoryAsset".id = "InventoryChange"."assetId" WHERE "InventoryChange"."customerId" ${customer}`)} ORDER BY "InventoryChange"."customerId" DESC, "InventoryChange".at DESC, "InventoryChange".id DESC LIMIT ${WINDOW})`;
  const customers = inventories.all.flatMap((w) => customerOf(w.id) ?? []);
  const parts = [
    ...(customers.length ? [sql`SELECT c.* FROM unnest(${customers}::text[]) AS one(id) CROSS JOIN LATERAL ${of(asIs("= one.id"))} c`] : []),
    ...(customers.length < inventories.all.length ? [sql`SELECT * FROM ${of(asIs("IS NULL"))} o`] : []),
  ];
  return db.rows(sql`${joined(parts, " UNION ALL ")} ORDER BY 3 DESC, 1 DESC LIMIT ${WINDOW}`, columns);
}

/** The assets that something changed on, the last ones first, each once with its last change. One import doesn't fill the list while there is something else. */
export async function changedAssets({ user, inventories: ask }: OfInventories) {
  const inventories = await ask();
  if (!inventories.all.length) return [];
  const since = inDays(-CHANGED_DAYS);
  const [shown, others, seen, together] = [[] as Changed[], [] as Changed[], new Set<string>(), new Map<string, number>()];
  const few = !seesAllAssets(user) && (await db.rows(sql`SELECT count(*)::int AS n FROM (SELECT 1 FROM ${only("InventoryAsset", inventories.assets)} LIMIT ${FEW}) a`, { n: "int" }))[0]!.n < FEW;
  let before: Changed | undefined;
  for (let round = 0; round < 4 && shown.length < LIST; round++) {
    const rows = await changedBefore(inventories, few, since, before, [...together].flatMap(([key, n]) => (n < OF_ONE ? [] : [key])));
    for (const r of rows) {
      if (seen.has(r.asset)) continue;
      seen.add(r.asset);
      const n = together.get(r.together) ?? 0;
      if (n < OF_ONE) together.set(r.together, n + 1);
      (n < OF_ONE ? shown : others).push(r);
    }
    if (rows.length < WINDOW) break;
    before = rows.at(-1);
  }
  const chosen = [...shown.slice(0, LIST), ...others].slice(0, LIST).sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1));
  if (!chosen.length) return [];
  const [rows, assets, counts] = await Promise.all([
    db.InventoryChange.where((c) => c.id.in(chosen.map((c) => c.id))).all(),
    assetsHere(inventories, chosen.map((c) => c.asset)),
    db.rows(sql`SELECT "assetId" AS id, count(*)::int AS n FROM ${only("InventoryChange", (c) => and(isChange(c), c.at.gte(since), c.assetId.in(chosen.map((x) => x.asset))))} GROUP BY 1`, { id: "text", n: "int" }),
  ]);
  const said = new Map((await changesOnPage(user, rows)).map((c) => [c.id, c]));
  // One that was deleted in the meantime is gone with its history.
  return chosen.flatMap((c) => {
    const [change, asset] = [said.get(c.id), assets.get(c.asset)];
    return change && asset ? [{ asset, change, /** What else changed on it in these days. */ more: (counts.find((n) => n.id === c.asset)?.n ?? 1) - 1 }] : [];
  });
}

// ── What is new ──

const NEW_DAYS = 14;
export async function newAssets({ inventories: ask }: OfInventories) {
  const inventories = await ask();
  const fresh: Where<"InventoryAsset"> = (a) => and(inventories.assets(a), a.state.eq("active"), a.firstSeenAt.gte(inDays(-NEW_DAYS)));
  const [ids, types] = await Promise.all([
    // What came in together: what can be reached from the internet first, and the networks around them last.
    db.rows(sql`SELECT id, "firstSeenAt" AS at FROM ${only("InventoryAsset", fresh)} ORDER BY "firstSeenAt" DESC, exposure = 'exposed' DESC, type = 'network', COALESCE("ipKey", key), id LIMIT ${LIST}`, { id: "text", at: "date" }),
    db.rows(sql`SELECT type, count(*)::int AS n FROM ${only("InventoryAsset", fresh)} GROUP BY 1`, { type: "text", n: "int" }),
  ]);
  const assets = await assetsHere(inventories, ids.map((r) => r.id));
  return {
    of: single(inventories),
    days: NEW_DAYS,
    total: types.reduce((n, t) => n + t.n, 0),
    types: types.map((t) => t.type as AssetType),
    items: ids.flatMap(({ id, at }) => { const asset = assets.get(id); return asset ? [{ ...asset, at: at.toISOString() }] : []; }),
  };
}

// ── What can be reached from the internet ──

const EXPOSED_DAYS = 30;
/** Addresses, hosts and devices, as in the list that a press on a number opens. The names that lead to them are domains. */
export async function exposedAssets({ user, inventories: ask }: OfInventories) {
  const inventories = await ask();
  const here: Where<"InventoryAsset"> = (a) => and(inventories.assets(a), a.state.eq("active"), a.type.in([...LIST_KINDS.hosts]));
  const since = inDays(-EXPOSED_DAYS);
  const of = single(inventories);
  const [levels, found, ownerless] = await Promise.all([
    db.rows(sql`SELECT "customerId" AS customer, exposure, count(*)::int AS n FROM ${only("InventoryAsset", here)} GROUP BY 1, 2`, { customer: "text?", exposure: "text", n: "int" }),
    // New is what was found in these days, and what was known and became exposed.
    db.rows(
      sql`WITH became AS (SELECT "assetId" AS id, max(at) AS at FROM ${only("InventoryChange", (c) => and(inventories.belongs(c), c.kind.eq("exposure"), c.at.gte(since), holds(c.after, { level: "exposed" })))} GROUP BY 1)
        SELECT * FROM (SELECT "InventoryAsset".id, "customerId" AS customer, GREATEST(became.at, "firstSeenAt") AS at, count(*) OVER (PARTITION BY "customerId")::int AS n,
          row_number() OVER (PARTITION BY "customerId" ORDER BY GREATEST(became.at, "firstSeenAt") DESC, "ipKey", key)::int AS i
          FROM ${only("InventoryAsset", (a) => and(here(a), a.exposure.eq("exposed")))} LEFT JOIN became ON became.id = "InventoryAsset".id WHERE became.id IS NOT NULL OR "firstSeenAt" >= ${since}) x
        WHERE i <= ${of ? LIST : 1} ORDER BY i`,
      { id: "text", customer: "text?", at: "date", n: "int", i: "int" },
    ),
    of ? withoutOwner(user, customerOf(of)) : null,
  ]);
  const count = (exposure: Exposure, id?: string) => levels.filter((l) => l.exposure === exposure && (id === undefined || l.customer === customerOf(id))).reduce((n, l) => n + l.n, 0);
  const assets = of ? await assetsHere(inventories, found.map((r) => r.id)) : new Map<string, AssetOnHome>();
  return {
    of,
    days: EXPOSED_DAYS,
    counts: { exposed: count("exposed"), restricted: count("restricted"), internal: count("internal"), unknown: count("unknown") },
    /** With more than one inventory: how it is in each, what is new first. */
    each: of ? [] : inventories.all.map((w) => ({ ...w, exposed: count("exposed", w.id), found: found.find((r) => r.customer === customerOf(w.id))?.n ?? 0 })).filter((w) => w.exposed).sort((a, b) => b.found - a.found || b.exposed - a.exposed),
    found: of ? (found[0]?.n ?? 0) : found.reduce((n, r) => n + r.n, 0),
    items: found.flatMap(({ id, at }) => { const asset = assets.get(id); return asset ? [{ ...asset, at: at.toISOString() }] : []; }),
    /** How many of them nobody answers for. Null: that isn't for this person, or it is of several inventories. */
    ownerless,
  };
}
/** As in the list behind the number. */
async function withoutOwner(user: SessionUser, customerId: string | null): Promise<number | null> {
  const seen = await listRules(user, customerId);
  return ownersSeen(seen).length ? countAssets(user, customerId, { kind: "hosts", exposure: ["exposed"], owner: ["none"] }, seen) : null;
}

// ── Certificates that run out ──

const EXPIRES_DAYS = 30;
/** Those that somebody still finds on an asset, around today: what expired last, and what expires next. */
export async function expiringCertificates({ inventories: ask }: OfInventories) {
  const inventories = await ask();
  const now = new Date();
  const shown: Where<"InventoryCertificateUse"> = (u) => and(u.endedAt.isNull(), u.asset.some((a) => and(inventories.assets(a), a.state.eq("active"))));
  const used: Where<"InventoryCertificate"> = (c) => and(inventories.belongs(c), c.notAfter.lte(inDays(EXPIRES_DAYS)), c.uses.some(shown));
  const of = (rule: Where<"InventoryCertificate">) => db.InventoryCertificate.where(used).where(rule).limit(LIST).select("id", "subject", "names", "notAfter");
  const [expired, next, counts] = await Promise.all([
    of((c) => c.notAfter.lt(now)).orderBy([(c) => c.notAfter.desc(), (c) => c.id.asc()]).all(),
    of((c) => c.notAfter.gte(now)).orderBy([(c) => c.notAfter.asc(), (c) => c.id.asc()]).all(),
    db.rows(sql`SELECT count(*) FILTER (WHERE "notAfter" < ${now})::int AS expired, count(*) FILTER (WHERE "notAfter" >= ${now})::int AS soon FROM ${only("InventoryCertificate", used)}`, { expired: "int", soon: "int" }),
  ]);
  // Half of them each, and more of one when there are few of the other.
  const past = expired.slice(0, Math.max(Math.floor(LIST / 2), LIST - next.length)).reverse();
  const items = [...past, ...next].slice(0, LIST);
  // Where it is: a name says more than an address.
  const places = await db.rows(
    sql`SELECT "InventoryCertificateUse"."certificateId" AS id, count(DISTINCT a.id)::int AS n, (array_agg(a.id ORDER BY a.type = 'domain' DESC, a.key))[1] AS asset
      FROM ${only("InventoryCertificateUse", (u) => and(u.certificateId.in(items.map((c) => c.id)), shown(u)))} JOIN "InventoryAsset" a ON a.id = "InventoryCertificateUse"."assetId" GROUP BY 1`,
    { id: "text", n: "int", asset: "text" },
  );
  const assets = await assetsHere(inventories, places.map((p) => p.asset));
  return {
    of: single(inventories),
    days: EXPIRES_DAYS,
    expired: counts[0]!.expired,
    soon: counts[0]!.soon,
    items: items.flatMap(({ notAfter, ...c }) => { const place = places.find((p) => p.id === c.id); const asset = assets.get(place?.asset ?? ""); return asset ? [{ ...c, notAfter: notAfter!.toISOString(), asset, more: place!.n - 1 }] : []; }),
  };
}

// ── What waits for an answer ──

/** By who suggested it, the most first. An inventory can have suggestions before there is anything in it. */
export async function waitingReviews({ user }: OfInventories) {
  const [rows, sources, customers] = await Promise.all([
    db.rows(sql`SELECT "customerId" AS customer, "sourceId" AS source, kind, count(*)::int AS n FROM ${only("InventoryProposal", await reviewable(user))} GROUP BY 1, 2, 3 ORDER BY 4 DESC, 3`, { customer: "text?", source: "text", kind: "text", n: "int" }),
    sourceNames(user),
    db.Customer.where({ archived: false }).select("id", "name").all(),
  ]);
  const found = new Map<string, { whose: Whose; source: string; name: string; count: number; kinds: { kind: ProposalKind; count: number }[] }>();
  for (const { customer, source, kind, n } of rows) {
    const name = customer ? customers.find((c) => c.id === customer)?.name : "";
    if (name === undefined) continue;
    const key = `${customer} ${source}`;
    const one = found.get(key) ?? { whose: { id: customer ?? OWN_INVENTORY, name }, source, name: sources.get(source)?.name ?? "", count: 0, kinds: [] };
    one.count += n;
    one.kinds.push({ kind: kind as ProposalKind, count: n });
    found.set(key, one);
  }
  const all = [...found.values()].sort((a, b) => b.count - a.count);
  const whoseAll = [...new Set(all.map((s) => s.whose.id))];
  return { of: whoseAll.length === 1 ? whoseAll[0]! : null, total: all.reduce((n, s) => n + s.count, 0), items: all.slice(0, LIST), more: Math.max(0, all.length - LIST) };
}
