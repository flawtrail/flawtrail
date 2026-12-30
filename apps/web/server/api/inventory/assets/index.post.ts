import { assetSchema } from "@flawtrail/core/inventory";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { z } from "zod";
import { assertFilledIn } from "../../../utils/inventory/required";

const body = z.object({ customer: z.string().min(1).max(64), asset: assetSchema.pick({ type: true, value: true, name: true, network: true, hostname: true, system: true, environment: true, owner: true, team: true, tags: true, os: true, hosting: true, fields: true, exposure: true }) });

/** One that somebody types in. It goes the same way as what a scanner sends, so one that is known already gets what is new. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const b = await readValid(event, body);
  const customerId = await requireInventoryOf(user, b.customer);
  await assertFilledIn(b.asset.type, b.asset, true);
  const { results } = await takeIn(db, { source: await byHand(db), customerId, assets: [b.asset], byId: user.id, held: true });
  const r = results[0]!;
  if (r.result === "rejected" || !r.assetId) throw createError({ statusCode: 400, statusMessage: r.why[0] ?? "That can't be added." });
  await recordActivity(event, { actor: user, action: r.result === "created" ? "added_asset" : "updated_asset", entityType: "inventory", entityId: r.assetId, metadata: { name: r.what, type: b.asset.type } });
  // Whoever only sees the assets of their own systems may have added one for somebody else.
  const seen = !!(await db.InventoryAsset.where({ id: r.assetId }).where(inventoryScope(user)).select("id").first());
  return { id: r.assetId, isNew: r.result === "created", seen, why: r.why };
});
