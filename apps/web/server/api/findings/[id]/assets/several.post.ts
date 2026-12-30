import { z } from "zod";
import { linkFinding, requireLinking } from "../../../../utils/inventory/findings";

const body = z.object({ assets: z.array(z.object({ assetId: z.string().min(1).max(64), serviceId: z.string().max(64).nullable().default(null) })).min(1).max(200) });

/** Says that several assets of the same customer are affected, as somebody chose them in a list. Those that were linked already stay as they are. */
export default defineEventHandler(async (event) => {
  const { finding, engagement, customerId, user } = await requireLinking(event, param(event));
  const { assets } = await readValid(event, body);
  const ids = [...new Set(assets.map((a) => a.assetId))];
  const there = await db.InventoryAsset.where((a) => a.id.in(ids)).where({ customerId, mergedIntoId: null }).where(inventoryScope(user)).select("id").all();
  // One that they can't see: nothing is linked, so that they don't think that it was.
  if (there.length < ids.length) throw sayError(404, "missing.asset");
  let linked = 0;
  for (const { assetId, serviceId } of assets) if (!(await linkFinding(event, user, finding, { id: assetId }, { serviceId })).already) linked++;
  if (linked) await tellInventory(engagement.engagement, [finding.id], user.id);
  return { linked };
});
