import { and, everything, only, or, sql, there } from "@flawtrail/db";
import { assetsWhere, filterSchema, listRules } from "../../utils/inventory";
import { changesOnPage } from "../../utils/inventory/changes";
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
  const seen = await listRules(user, customerId);
  const rows = await db.rows(
    sql`WITH RECURSIVE part AS (
        SELECT id, id AS kept FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), assetsWhere(customerId, { ...q, state: "any" }, seen)(a)))}
        UNION ALL SELECT a.id, part.kept FROM "InventoryAsset" a JOIN part ON a."mergedIntoId" = part.id
      ) SELECT "InventoryChange".id, part.kept FROM ${only("InventoryChange", (c) => and(c.customerId.eq(customerId), all ? everything() : isChange(c), from ? or(c.at.lt(from), and(c.at.eq(from), c.id.lt(id ?? ""))) : everything()))}
      JOIN part ON part.id = "InventoryChange"."assetId" ORDER BY "InventoryChange".at DESC, "InventoryChange".id DESC LIMIT ${PAGE + 1}`,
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
