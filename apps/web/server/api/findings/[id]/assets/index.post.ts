import { z } from "zod";
import { linkFinding, requireLinking } from "../../../../utils/inventory/findings";

const body = z.object({ assetId: z.string().min(1).max(64), serviceId: z.string().max(64).nullable().default(null), endpointId: z.string().max(64).nullable().default(null) });

/** Says that an asset of the same customer is affected: all of it, one service or one page. Neither of the two changes. */
export default defineEventHandler(async (event) => {
  const { finding, engagement, customerId, user } = await requireLinking(event, param(event));
  const b = await readValid(event, body);
  const asset = await db.InventoryAsset.where({ id: b.assetId, customerId, mergedIntoId: null }).where(inventoryScope(user)).select("id", "key").first();
  if (!asset) throw sayError(404, "missing.asset");
  const linked = await linkFinding(event, user, finding, asset, b);
  if (!linked.already) await tellInventory(engagement.engagement, [finding.id], user.id);
  return linked;
});
