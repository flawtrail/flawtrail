import { ASSET_TYPES, ENGAGEMENT_GIVES, FINDING_GIVES, OWN_INVENTORY, asKept, effectivePolicy, onlyOwn, ownParts, partOf, readParts, typePolicy, type AssetType, type Gives, type Policy, type PolicyPart, type PolicyParts } from "@flawtrail/core/inventory";
import type { Db } from "../client";
import { newId } from "../ids";
import { addAll, json } from "../query";
import { sql } from "../sql";
import { ORG_POLICY, assetFields } from "./policy";

// How the inventory works, as an administrator changes it: for everybody (the row "org"), or for one customer, of which
// only what is different is kept. What is there already follows when the worker goes through it (tidy.ts).

/** Everything that has an inventory, and how it works. Null: the organisation's own. */
export type Policies = Map<string | null, Policy>;
interface Kept {
  org: unknown;
  customers: Map<string, unknown>;
}
async function kept(db: Db): Promise<Kept> {
  const rows = await db.InventoryPolicy.select("id", "data").all();
  return { org: rows.find((r) => r.id === ORG_POLICY)?.data, customers: new Map(rows.filter((r) => r.id !== ORG_POLICY).map((r) => [r.id, r.data])) };
}
async function policies(db: Db, { org, customers }: Kept): Promise<Policies> {
  const has = await db.rows(sql`SELECT DISTINCT "customerId" AS id FROM "InventorySpace"`, { id: "text?" });
  return new Map(has.map(({ id }) => [id, effectivePolicy(org, id ? customers.get(id) : undefined)]));
}
export const allPolicies = async (db: Db): Promise<Policies> => policies(db, await kept(db));

export interface PolicyChange {
  /** Null: for everybody. */
  customerId: string | null;
  set: PolicyParts;
  /** A customer: back to what holds for everybody. */
  reset?: readonly PolicyPart[];
}
export interface PolicySaved {
  changed: PolicyPart[];
  before: Policy;
  after: Policy;
}
/** Why something can't be changed. `about`: which sentence that is in the app, where it has one. */
export class SettingsError extends Error {
  constructor(
    message: string,
    readonly about?: "fieldGone" | "typeStays" | "cantBecome" | "fieldStays" | "fieldInUse",
    readonly count = 0,
  ) {
    super(message);
  }
}

/** Findings, and engagements, can only give what they have. A field in the archive may stay: it gives nothing until it is back. */
async function checkGives(db: Db, set: PolicyParts): Promise<void> {
  const named = (part: "findings" | "engagements") => { const f = (set[part] as Partial<Gives> | undefined)?.fields; return Array.isArray(f) ? f : []; };
  const fields = named("engagements").length ? (await assetFields(db, { archived: true })).map((f) => f.key) : [];
  const wrong = [
    ...named("findings").filter((f) => !(FINDING_GIVES as readonly string[]).includes(f)).map((f) => `A finding can't give “${f}”`),
    ...named("engagements").filter((f) => !(ENGAGEMENT_GIVES as readonly string[]).includes(f) && !fields.includes(f)).map((f) => `An engagement can't give “${f}”`),
  ];
  if (wrong.length) throw new SettingsError(wrong.slice(0, 3).join(". "));
}

/** What would be kept, and what counts before and after. */
function planned(now: Kept, c: PolicyChange): { data: Record<string, unknown> } & PolicySaved {
  const read = readParts(c.set);
  if ("error" in read) throw new SettingsError(read.error);
  const raw = c.customerId ? now.customers.get(c.customerId) : now.org;
  const back = Object.fromEntries((c.reset ?? []).map((part) => [part, undefined]));
  const data = asKept(raw, { ...(c.customerId ? onlyOwn(effectivePolicy(now.org), read.parts) : read.parts), ...back });
  const of = (row: unknown) => (c.customerId ? effectivePolicy(now.org, row) : effectivePolicy(row));
  const [before, after] = [of(raw), of(data)];
  const changed = [...new Set([...(Object.keys(read.parts) as PolicyPart[]), ...(c.reset ?? [])])].filter((part) => JSON.stringify(partOf(before, part)) !== JSON.stringify(partOf(after, part)) || ownParts(raw).includes(part) !== ownParts(data).includes(part));
  return { data, changed, before, after };
}

/** Two administrators at once each change their own part, and neither undoes what the other did. */
export async function savePolicy(db: Db, c: PolicyChange): Promise<PolicySaved> {
  await checkGives(db, c.set);
  return db.transaction(async (tx) => {
    await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext('inventory settings'))`);
    const { data, ...saved } = planned(await kept(tx), c);
    if (saved.changed.length) {
      const id = c.customerId ?? ORG_POLICY;
      if (c.customerId && !Object.keys(data).length) await tx.InventoryPolicy.where({ id }).deleteAndCount();
      else {
        await addAll(tx, "InventoryPolicy", [{ id, customerId: c.customerId, data: json(data) }], { skip: true });
        await tx.InventoryPolicy.where({ id }).updateAndCount({ data: json(data) });
      }
      await followSettings(tx, {});
    }
    return saved;
  });
}

/** What goes, and when nobody does anything about it, because of settings that aren't saved yet. */
export interface PolicyImpact {
  history: { changes: number; assets: number; since: string | null };
  records: number;
  images: number;
  /** Pictures from before something was blacked out. */
  originals: number;
  /** Assets that go to the archive. */
  archive: number;
}
export async function policyImpact(db: Db, c: PolicyChange): Promise<PolicyImpact> {
  await checkGives(db, c.set);
  const now = await kept(db);
  const { data, changed } = planned(now, c);
  const [before, after] = [await policies(db, now), await policies(db, c.customerId ? { ...now, customers: new Map(now.customers).set(c.customerId, data) } : { ...now, org: data })];
  const out: PolicyImpact = { history: { changes: 0, assets: 0, since: null }, records: 0, images: 0, originals: 0, archive: 0 };
  // Those that would have the same rules are counted together: there can be hundreds of customers.
  const groups = (rule: (p: Policy) => object | null) => {
    const by = new Map<string, { rule: object; ids: string[] }>();
    for (const [id, p] of after) {
      const r = rule(p);
      if (!r || JSON.stringify(r) === JSON.stringify(rule(before.get(id)!))) continue;
      const key = JSON.stringify(r);
      by.set(key, { rule: r, ids: [...(by.get(key)?.ids ?? []), id ?? OWN_INVENTORY] });
    }
    return [...by.values()];
  };
  const among = (ids: string[]) => sql`COALESCE("customerId", ${OWN_INVENTORY}) = ANY(${ids}::text[])`;
  if (changed.includes("history"))
    for (const { rule, ids } of groups((p) => (p.history.keep === "all" ? null : p.history.keep === "months" ? { months: p.history.months } : { changes: p.history.changes }))) {
      const { months, changes } = rule as { months?: number; changes?: number };
      const old = months === undefined ? sql`n > ${changes!}::int` : sql`at < ${ago(months)}`;
      const [r] = await db.rows(
        sql`SELECT count(*)::int AS n, count(DISTINCT "assetId")::int AS assets, min(at) AS since FROM (SELECT "assetId", at, row_number() OVER (PARTITION BY "assetId" ORDER BY at DESC, id DESC) AS n FROM "InventoryChange" WHERE ${among(ids)}) x WHERE ${old}`,
        { n: "int", assets: "int", since: "date?" },
      );
      out.history.changes += r!.n;
      out.history.assets += r!.assets;
      const since = r!.since?.toISOString() ?? null;
      if (since && (!out.history.since || since < out.history.since)) out.history.since = since;
    }
  if (changed.includes("records"))
    for (const { rule, ids } of groups((p) => (p.records.months ? { months: p.records.months } : null)))
      out.records += (await db.rows(sql`SELECT count(*)::int AS n FROM "InventoryRecord" r WHERE ${oldRecord((rule as { months: number }).months)} AND r."assetId" IN (SELECT id FROM "InventoryAsset" WHERE ${among(ids)})`, { n: "int" }))[0]!.n;
  if (changed.includes("images")) {
    for (const { rule, ids } of groups((p) => (p.images.months ? { months: p.images.months } : null)))
      out.images += (await db.rows(sql`SELECT count(*)::int AS n FROM "InventoryImage" i WHERE i."createdAt" < ${ago((rule as { months: number }).months)} AND i."assetId" IN (SELECT id FROM "InventoryAsset" WHERE ${among(ids)})`, { n: "int" }))[0]!.n;
    for (const { rule, ids } of groups((p) => (p.images.originalDays ? { days: p.images.originalDays } : null)))
      out.originals += (await db.rows(sql`SELECT count(*)::int AS n FROM "InventoryImage" i WHERE ${oldOriginal((rule as { days: number }).days)} AND i."assetId" IN (SELECT id FROM "InventoryAsset" WHERE ${among(ids)})`, { n: "int" }))[0]!.n;
  }
  for (const type of ASSET_TYPES)
    if (changed.includes(`types.${type}`))
      for (const { rule, ids } of groups((p) => (typePolicy(p, type).archiveDays ? { days: typePolicy(p, type).archiveDays } : null)))
        out.archive += (await db.rows(sql`SELECT count(*)::int AS n FROM "InventoryAsset" WHERE ${unseen(type, (rule as { days: number }).days)} AND ${among(ids)}`, { n: "int" }))[0]!.n;
  return out;
}

// What is past its time, the same in the counting above and in the tidying.
export const ago = (months: number) => sql`((now() AT TIME ZONE 'UTC') - make_interval(months => ${months}::int))`;
/** What a source sent, as `r`. One that it goes on sending is as new as the last time. */
export const oldRecord = (months: number) => sql`r."receivedAt" < ${ago(months)} AND NOT EXISTS (SELECT 1 FROM "InventoryObservation" o WHERE o."recordId" = r.id AND o."lastAt" >= ${ago(months)})`;
/** A picture, as `i`, that something was blacked out in so many days ago. */
export const oldOriginal = (days: number) => sql`EXISTS (SELECT 1 FROM "Asset" f WHERE f.id = i."redactedId" AND f."createdAt" < (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int))`;
/** Assets that went unseen for too long. Not one that somebody typed in and no source knows: nothing ever looks for that. */
export const unseen = (type: AssetType, days: number) => sql`type = ${type} AND state = 'active' AND "mergedIntoId" IS NULL AND "lastSeenAt" < (now() AT TIME ZONE 'UTC') - make_interval(days => ${days}::int)
  AND ("createdById" IS NULL OR "firstSeenAt" <> "lastSeenAt" OR EXISTS (SELECT 1 FROM "InventoryObservation" o WHERE o."assetId" = "InventoryAsset".id)
    OR EXISTS (SELECT 1 FROM "InventoryFact" f JOIN "InventorySource" s ON s.id = f."sourceId" AND s.kind <> 'manual' WHERE f."assetId" = "InventoryAsset".id))`;

/** What the worker has to go through again (tidy.ts). */
export interface FollowJob {
  /** The source these fields belong to now, or don't any more: what counts is worked out again where sources disagree. */
  leads?: { sourceId: string; fields: string[] };
}
export const TIDY_JOB = "inventory-tidy";
/** Has the worker go through what is there after settings were changed. In the same transaction as the change. */
export const followSettings = (tx: Db, job: FollowJob) => addAll(tx, "Job", [{ id: newId(), type: TIDY_JOB, payload: json({ ...job }), maxAttempts: 3 }]);
