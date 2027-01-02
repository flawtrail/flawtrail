import { ASSET_TYPES, typePolicy, type Policy } from "@flawtrail/core/inventory";
import { and } from "@prisma/orm-postgres/orm-client";
import type { Db } from "../client";
import { newId } from "../ids";
import { count, json } from "../query";
import { queuePluginEvents } from "../plugins";
import { sql } from "../sql";
import { queueWebhooks } from "../webhooks";
import { BULK_JOB } from "./bulk";
import { lockInventory, networksCount, resettle, writeChanges } from "./edit";
import { tidyHistory, tidyObservationHistory } from "./history";
import { tidyInventoryImages } from "./images";
import { domainsFollow, exposureNow, inheritTags } from "./intake";
import { ago, allPolicies, oldRecord, TIDY_JOB, unseen, type FollowJob } from "./settings";
import { change } from "./put";
import { grouped } from "./settle";

// Once a day the worker goes through the inventories, and right after somebody changed the settings: the history to the
// length it is kept, what sources sent and pictures past their time, what nobody has seen for long to the archive, and
// from where something can be reached unknown again when nobody confirmed it. A few hundred at a time, so that what
// comes in meanwhile never waits for long. All of it can be done again without harm.

const AT_ONCE = 500;
const DAY_MS = 86_400_000;

/** The job for today, when there is something to go through. There is only ever one of these, however many workers there are. */
export async function queueInventoryTidy(db: Db, now = new Date()): Promise<number> {
  return db.run(sql`
    INSERT INTO "Job" (id, type, payload, "maxAttempts", "runAfter", "createdAt")
    SELECT ${TIDY_JOB}, ${TIDY_JOB}, '{}', 3, ${now}, ${now} WHERE EXISTS (SELECT 1 FROM "InventoryAsset") OR EXISTS (SELECT 1 FROM "Asset" WHERE kind = 'inventory')
    ON CONFLICT (id) DO UPDATE SET status = 'queued', attempts = 0, "runAfter" = EXCLUDED."runAfter", "createdAt" = EXCLUDED."createdAt", error = NULL, "finishedAt" = NULL
      WHERE "Job".status IN ('done', 'failed') AND "Job"."finishedAt" < ${new Date(now.getTime() - DAY_MS)}`);
}

export interface Tidied {
  changes: number;
  records: number;
  images: number;
  originals: number;
  archived: number;
  exposures: number;
}
export async function tidyInventory(db: Db, job: FollowJob = {}, now = new Date()): Promise<Tidied> {
  const out: Tidied = { changes: 0, records: 0, images: 0, originals: 0, archived: 0, exposures: 0 };
  if (job.leads) await settleAgain(db, job.leads);
  for (const [customerId, policy] of await allPolicies(db)) {
    // First what adds to the history, then the history.
    out.archived += await archive(db, customerId, policy, now);
    out.exposures += await confirm(db, customerId, policy, now);
    await passOnTags(db, customerId, policy);
    out.records += await dropRecords(db, customerId, policy);
    out.changes += await shorten(db, customerId, policy);
    out.changes += await tidyObservationHistory(db, customerId, policy.history);
  }
  ({ images: out.images, originals: out.originals } = await tidyInventoryImages());
  await db.Job.where((j) => and(j.type.in([TIDY_JOB, BULK_JOB]), j.id.neq(TIDY_JOB), j.status.in(["done", "failed"]), j.finishedAt.lt(new Date(now.getTime() - 3 * DAY_MS)))).deleteAndCount();
  return out;
}

/** In one transaction that nothing else changes this inventory during. */
const holding = <T>(db: Db, customerId: string | null, work: (tx: Db) => Promise<T>): Promise<T> =>
  db.transaction(
    async (tx) => {
      await lockInventory(tx, customerId);
      return work(tx);
    },
    { timeout: 120_000 },
  );

/** Not by hand, so whatever is seen again comes back by itself (intake.ts). */
async function archive(db: Db, customerId: string | null, policy: Policy, now: Date): Promise<number> {
  let all = 0;
  const keys: string[] = [];
  for (const type of ASSET_TYPES) {
    const { archiveDays: days } = typePolicy(policy, type);
    if (!days) continue;
    for (let done = AT_ONCE; done === AT_ONCE; all += done)
      done = await holding(db, customerId, async (tx) => {
        const ids = (await tx.rows(sql`SELECT id FROM "InventoryAsset" WHERE ${unseen(type, days)} AND "customerId" IS NOT DISTINCT FROM ${customerId} ORDER BY id LIMIT ${AT_ONCE}`, { id: "text" })).map((r) => r.id);
        if (!ids.length) return 0;
        const assets = await tx.InventoryAsset.where((a) => a.id.in(ids)).select("id", "customerId", "key", "revision").all();
        const at = now.toISOString();
        await change(tx, "InventoryAsset", { state: "text", revision: "integer", updatedAt: "timestamp" }, assets.map((a) => ({ id: a.id, state: "archived", revision: a.revision + 1, updatedAt: at })));
        await writeChanges(tx, assets.map((a) => ({ id: newId(), assetId: a.id, customerId, kind: "state", what: "unseen", before: "active", after: { state: "archived", days }, observedAt: at, at })));
        await domainsFollow(tx, ids);
        await networksCount(tx, ids);
        keys.push(...assets.slice(0, 50 - keys.length).map((a) => a.key));
        return assets.length;
      });
  }
  // In the audit log once, however many there were.
  if (all) {
    const event = await db.ActivityEvent.create({ action: "archived_asset", entityType: "inventory", metadata: json({ name: all === 1 ? keys[0]! : `${all} assets`, assets: keys, count: all, unseen: true }) });
    await Promise.all([queueWebhooks(db, event), queuePluginEvents(db, event)]);
  }
  return all;
}

/** From where something can be reached counts for as long as the settings say, and then it is unknown until somebody sees it again. */
async function confirm(db: Db, customerId: string | null, policy: Policy, now: Date): Promise<number> {
  let all = 0;
  let last = "";
  for (;;) {
    const ids = (
      await db.rows(
        sql`SELECT a.id FROM "InventoryAsset" a WHERE a."customerId" IS NOT DISTINCT FROM ${customerId} AND a."mergedIntoId" IS NULL AND a.id > ${last}
          AND (EXISTS (SELECT 1 FROM "InventoryExposure" e WHERE e."assetId" = a.id) OR (a.type = 'ip' AND EXISTS (SELECT 1 FROM "InventoryService" s WHERE s."assetId" = a.id AND s.state = 'open')))
          ORDER BY a.id LIMIT ${AT_ONCE}`,
        { id: "text" },
      )
    ).map((r) => r.id);
    if (!ids.length) return all;
    last = ids.at(-1)!;
    all += await holding(db, customerId, async (tx) => {
      const [assets, exposures, services] = await Promise.all([
        tx.InventoryAsset.where((a) => a.id.in(ids)).select("id", "type", "ipKey", "exposure", "exposedVia", "revision").all(),
        tx.InventoryExposure.where((e) => e.assetId.in(ids)).all(),
        tx.InventoryService.where((s) => and(s.assetId.in(ids), s.state.eq("open"))).select("assetId", "state").all(),
      ]);
      const [e, s] = [grouped(exposures, (x) => x.assetId), grouped(services, (x) => x.assetId)];
      const other = assets.flatMap((a) => {
        const is = exposureNow(a, e.get(a.id) ?? [], s.get(a.id) ?? [], policy, now);
        return is.level === a.exposure && is.via === a.exposedVia ? [] : [{ a, is }];
      });
      if (!other.length) return 0;
      const at = now.toISOString();
      await change(tx, "InventoryAsset", { exposure: "text", exposedVia: "text", revision: "integer", updatedAt: "timestamp" }, other.map(({ a, is }) => ({ id: a.id, exposure: is.level, exposedVia: is.via, revision: a.revision + 1, updatedAt: at })));
      await writeChanges(tx, other.map(({ a, is }) => ({ id: newId(), assetId: a.id, customerId, kind: "exposure", what: is.level === "unknown" && e.has(a.id) ? "stale" : "exposure", before: { level: a.exposure, via: a.exposedVia }, after: { ...is, ...(is.level === "unknown" && e.has(a.id) && { days: policy.exposure.staleDays }) }, observedAt: at, at })));
      await domainsFollow(tx, other.map(({ a }) => a.id));
      return other.length;
    });
  }
}

/** What stands on a network counts for what is in it, or doesn't any more. */
const passOnTags = (db: Db, customerId: string | null, policy: Policy): Promise<void> =>
  holding(db, customerId, async (tx) => {
    if (policy.tags.inherit) await inheritTags(tx, { spaces: (await tx.InventorySpace.where({ customerId }).select("id").all()).map((s) => s.id) });
    else await tx.run(sql`UPDATE "InventoryAsset" SET "inheritedTags" = '{}' WHERE "customerId" IS NOT DISTINCT FROM ${customerId} AND cardinality("inheritedTags") > 0`);
  });

async function dropRecords(db: Db, customerId: string | null, policy: Policy): Promise<number> {
  const { months } = policy.records;
  if (!months) return 0;
  let all = 0;
  for (let done = AT_ONCE; done === AT_ONCE; all += done)
    done = await db.run(sql`DELETE FROM "InventoryRecord" WHERE id IN (SELECT r.id FROM "InventoryRecord" r JOIN "InventoryAsset" a ON a.id = r."assetId" AND a."customerId" IS NOT DISTINCT FROM ${customerId} WHERE ${oldRecord(months)} LIMIT ${AT_ONCE})`);
  return all;
}

async function shorten(db: Db, customerId: string | null, policy: Policy): Promise<number> {
  const { keep, changes, months } = policy.history;
  if (keep === "all") return 0;
  const here = sql`"customerId" IS NOT DISTINCT FROM ${customerId}`;
  const long = keep === "months" ? sql`SELECT DISTINCT "assetId" AS id FROM "InventoryChange" WHERE ${here} AND at < ${ago(months)} LIMIT ${AT_ONCE}` : sql`SELECT "assetId" AS id FROM "InventoryChange" WHERE ${here} GROUP BY "assetId" HAVING count(*) > ${changes} LIMIT ${AT_ONCE}`;
  let all = 0;
  for (;;) {
    const ids = (await db.rows(long, { id: "text" })).map((r) => r.id);
    const gone = await tidyHistory(db, ids, policy);
    all += gone;
    if (ids.length < AT_ONCE || !gone) return all;
  }
}

/** A field belongs to another source now. Only where more than one says something about it can that change anything. */
async function settleAgain(db: Db, { sourceId, fields }: NonNullable<FollowJob["leads"]>): Promise<void> {
  if (!fields.length || !(await count(db.InventorySource.where({ id: sourceId })))) return;
  const rows = await db.rows(
    sql`SELECT a."customerId" AS customer, a.id FROM "InventoryAsset" a JOIN "InventoryFact" f ON f."assetId" = a.id AND f.field = ANY(${fields}::text[]) WHERE a."mergedIntoId" IS NULL GROUP BY a.id HAVING count(DISTINCT f."sourceId") > 1 ORDER BY a.id`,
    { customer: "text?", id: "text" },
  );
  for (const [customer, these] of grouped(rows, (r) => r.customer ?? ""))
    for (let i = 0; i < these.length; i += AT_ONCE) await holding(db, customer || null, (tx) => resettle(tx, these.slice(i, i + AT_ONCE).map((r) => r.id), { byId: null, sourceId }));
}
