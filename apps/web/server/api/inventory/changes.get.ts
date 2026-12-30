import { and, asIs, everything, nothing, only, or, sql, there } from "@flawtrail/db";
import { filterSchema } from "../../utils/inventory";
import { changesOnPage } from "../../utils/inventory/changes";
import { assetsFor } from "../../utils/inventory/where";
import { z } from "zod";

const query = filterSchema.pick({ kind: true, space: true, net: true, provider: true, region: true, registered: true }).extend({
  customer: z.string().min(1).max(64),
  before: z.string().max(80).optional(),
  /** Everything that happened, also what was only found or filled in. */
  all: z.literal("1").optional(),
});
const PAGE = 50;

/** What changed in this part of the inventory, newest first. What was merged into an asset brings its own history along, as on the asset's page. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "inside");
  const { before, all, ...q } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const [at, id] = before?.split(" ") ?? [];
  const from = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const place = only("InventoryAsset", await assetsFor(user, customerId, { ...q, state: "any" }));
  // One network is few of them, so then the start is what is in it. Otherwise it is the newest changes, until there are enough.
  const rows = await db.rows(
    // The customer is in the order as well, because of the index: for PostgreSQL "none" isn't one value.
    sql`WITH RECURSIVE gone AS (
          SELECT id, "mergedIntoId" AS kept FROM ${only("InventoryAsset", (a) => and(a.customerId.eq(customerId), a.mergedIntoId.isNotNull()))}
          UNION ALL SELECT gone.id, a."mergedIntoId" FROM gone JOIN "InventoryAsset" a ON a.id = gone.kept WHERE a."mergedIntoId" IS NOT NULL
        ), last AS (SELECT gone.id, gone.kept FROM gone WHERE NOT EXISTS (SELECT 1 FROM gone g WHERE g.id = gone.kept)),
        here AS MATERIALIZED (SELECT id FROM ${q.net ? place : only("InventoryAsset", nothing)})
      SELECT "InventoryChange".id, "InventoryAsset".id AS kept FROM ${only("InventoryChange", (c) => and(c.customerId.eq(customerId), all ? everything() : isChange(c), from ? or(c.at.lt(from), and(c.at.eq(from), c.id.lt(id ?? ""))) : everything()))}
      LEFT JOIN last ON last.id = "InventoryChange"."assetId"
      JOIN ${place} ON "InventoryAsset".id = COALESCE(last.kept, "InventoryChange"."assetId")
      ${q.net ? sql`WHERE "InventoryChange"."assetId" IN (SELECT id FROM here UNION ALL SELECT last.id FROM last JOIN here ON here.id = last.kept)` : asIs("")} ORDER BY "InventoryChange"."customerId" DESC, "InventoryChange".at DESC, "InventoryChange".id DESC LIMIT ${PAGE + 1}`,
    { id: "text", kept: "text" },
  );
  const page = await db.InventoryChange.where((c) => c.id.in(rows.slice(0, PAGE).map((r) => r.id)))
    .orderBy([(c) => c.at.desc(), (c) => c.id.desc()])
    .include("asset", (a) => a.select("key"))
    .all();
  const [said, assets] = await Promise.all([changesOnPage(user, page), db.InventoryAsset.where((a) => a.id.in(rows.map((r) => r.kept))).select("id", "type", "key", "hostname").all()]);
  const now = new Map(rows.map((r) => [r.id, there(assets.find((a) => a.id === r.kept))]));
  const last = page.at(-1);
  return { items: said.map((c, i) => ({ ...c, asset: now.get(c.id)!, /** What it was called then, when it was another asset. */ then: page[i]!.assetId === now.get(c.id)!.id ? "" : page[i]!.asset!.key })), next: rows.length > PAGE && last ? `${last.at.toISOString()} ${last.id}` : null };
});
