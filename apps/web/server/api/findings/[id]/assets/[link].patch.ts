import { always, isTaken } from "@flawtrail/db";
import { z } from "zod";
import { lastSeen, linkKey, requireLinking } from "../../../../utils/inventory/findings";
import { assertPlace } from "../../../../utils/inventory/images";

const body = z.object({ serviceId: z.string().max(64).nullable().default(null), endpointId: z.string().max(64).nullable().default(null) });

/** Which part of the asset it is about. */
export default defineEventHandler(async (event) => {
  const { finding, user } = await requireLinking(event, param(event));
  const b = await readValid(event, body);
  const link = await db.InventoryFinding.where({ id: param(event, "link"), findingId: finding.id }).where((l) => l.asset.some(inventoryScope(user))).select("id", "assetId").include("asset", (a) => always(a.select("key"))).first();
  if (!link) throw sayError(404, "missing.asset");
  await assertPlace(link.assetId, b);
  try {
    await db.InventoryFinding.where({ id: link.id }).updateFirst({ serviceId: b.serviceId, endpointId: b.endpointId, observationId: await lastSeen(b), key: linkKey(finding.id, link.assetId, b) });
  } catch (e) {
    // The other link says the same already.
    if (!isTaken(e)) throw e;
    await db.InventoryFinding.where({ id: link.id }).deleteAndCount();
  }
  await recordActivity(event, { actor: user, action: "changed_asset_link", entityType: "finding", entityId: finding.id, engagementId: finding.engagementId, findingId: finding.id, systemId: finding.systemId, metadata: { name: link.asset.key } });
  return { ok: true };
});
