import { ASSET_TYPES } from "@flawtrail/core/inventory";
import { separate } from "@flawtrail/db/inventory";
import { z } from "zod";
import { orSay } from "../../../../utils/inventory/settings";

const ids = z.array(z.string().min(1).max(253)).max(1000).default([]);
const body = z.object({
  services: ids,
  names: ids,
  externals: ids,
  /** The asset that they belong to: one that is here, or a new one. */
  to: z.union([z.object({ assetId: z.string().min(1).max(64) }), z.object({ type: z.enum(ASSET_TYPES), value: z.string().trim().min(1).max(253) })]),
});

/** Some of what is known here belongs to another machine. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "review");
  const { to, ...parts } = await readValid(event, body);
  if ("assetId" in to && !(await db.InventoryAsset.where({ id: to.assetId, customerId: asset.customerId, mergedIntoId: null }).where(inventoryScope(user)).select("id").first())) throw sayError(404, "missing.asset");
  // Whether something is there already is only for who sees all of it.
  if (!("assetId" in to) && !seesAllAssets(user)) throw sayError(403, "role");
  // The one that is new is in the same network. A name isn't in one.
  const space = "assetId" in to ? null : await db.InventorySpace.where({ id: asset.spaceId }).select("name", "kind").first();
  const target = "assetId" in to ? to : { ...to, ...(space && space.kind !== "public" && { network: space.name }) };
  const done = await orSay(separate(db, asset.id, parts, target, await byPerson(user)));
  const other = await db.InventoryAsset.where({ id: done.assetId }).select("key").first();
  await recordActivity(event, { actor: user, action: "separated_assets", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, into: other?.key, created: done.created } });
  return { id: done.assetId, name: other?.key ?? "", seen: !!(await db.InventoryAsset.where({ id: done.assetId }).where(inventoryScope(user)).select("id").first()) };
});
