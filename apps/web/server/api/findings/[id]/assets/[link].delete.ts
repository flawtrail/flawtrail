import { always, count } from "@flawtrail/db";
import { doubtGiven } from "@flawtrail/db/inventory";
import { requireLinking } from "../../../../utils/inventory/findings";

/** The finding doesn't affect it after all. Both stay as they are. */
export default defineEventHandler(async (event) => {
  const { finding, user } = await requireLinking(event, param(event));
  const link = await db.InventoryFinding.where({ id: param(event, "link"), findingId: finding.id }).where((l) => l.asset.some(inventoryScope(user))).select("id", "assetId").include("asset", (a) => always(a.select("key"))).first();
  if (!link) throw sayError(404, "missing.asset");
  if (await db.InventoryFinding.where({ id: link.id }).deleteAndCount()) {
    await recordActivity(event, { actor: user, action: "unlinked_asset", entityType: "finding", entityId: finding.id, engagementId: finding.engagementId, findingId: finding.id, systemId: finding.systemId, metadata: { name: link.asset.key } });
    // What only this finding said about it is looked at again. It may still be linked to another of its services.
    if (!(await count(db.InventoryFinding.where({ findingId: finding.id, assetId: link.assetId })))) await doubtGiven(db, finding.id, link.assetId);
  }
  return { ok: true };
});
