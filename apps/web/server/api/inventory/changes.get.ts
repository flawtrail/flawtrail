import { and, everything, only, or, sql } from "@flawtrail/db";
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

/** What changed in this part of the inventory, newest first. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "inside");
  const { before, all, ...q } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const [at, id] = before?.split(" ") ?? [];
  const from = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const seen = await listRules(user, customerId);
  const rows = await db.rows(
    sql`SELECT "InventoryChange".id FROM ${only("InventoryChange", (c) => and(c.customerId.eq(customerId), all ? everything() : isChange(c), from ? or(c.at.lt(from), and(c.at.eq(from), c.id.lt(id ?? ""))) : everything()))}
      WHERE "InventoryChange"."assetId" IN (SELECT id FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), assetsWhere(customerId, { ...q, state: "any" }, seen)(a)))}) ORDER BY "InventoryChange".at DESC, "InventoryChange".id DESC LIMIT ${PAGE + 1}`,
    { id: "text" },
  );
  const page = await db.InventoryChange.where((c) => c.id.in(rows.slice(0, PAGE).map((r) => r.id)))
    .orderBy([(c) => c.at.desc(), (c) => c.id.desc()])
    .include("asset", (a) => a.select("id", "type", "key", "hostname"))
    .all();
  const said = await changesOnPage(user, page);
  const last = page.at(-1);
  return { items: said.map((c, i) => ({ ...c, asset: page[i]!.asset })), next: rows.length > PAGE && last ? `${last.at.toISOString()} ${last.id}` : null };
});
