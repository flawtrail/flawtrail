import { assetSchema, type AssetType } from "@flawtrail/core/inventory";
import { byHand, lockInventory, release, takeIn } from "@flawtrail/db/inventory";
import { z } from "zod";
import { assertFilledIn } from "../../../../utils/inventory/required";

const body = z.object({
  /** The one they were looking at. Somebody else may have changed it since. */
  revision: z.number().int(),
  /** What they say it is. null: they say there is none. */
  set: assetSchema.pick({ name: true, hostname: true, system: true, environment: true, owner: true, team: true, os: true, hosting: true, fields: true, exposure: true }).partial().default({}),
  /** Fields that they let go of, so that what the sources say counts again. */
  release: z.array(z.string().max(60)).max(100).default([]),
});

export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  const b = await readValid(event, body);
  if (asset.revision !== b.revision) throw sayError(409, "inventory.changedMeanwhile");
  await assertFilledIn(asset.type as AssetType, b.set, false);
  const by = await byPerson(user);
  const space = await db.InventorySpace.where({ id: asset.spaceId }).select("name", "kind").first();
  // All of it or nothing: what they let go of is only gone when the rest can be saved.
  const why = await db.transaction(async (tx) => {
    await lockInventory(tx, asset.customerId);
    if ((await tx.InventoryAsset.where({ id: asset.id }).select("revision").first())?.revision !== b.revision) throw sayError(409, "inventory.changedMeanwhile");
    // From where it can be reached is one answer when a person gives it: the new one takes the place of the one before, and that is one change.
    if (b.set.exposure) await tx.InventoryExposure.where({ assetId: asset.id, held: true }).deleteAndCount();
    const letGo = b.release.filter((f) => f !== "exposure" || !b.set.exposure);
    if (letGo.length) await release(tx, asset.id, letGo, by);
    if (!Object.keys(b.set).length) return [];
    const { results } = await takeIn(tx, { source: await byHand(tx), customerId: asset.customerId, assets: [{ type: asset.type, value: asset.key, ...(space?.kind !== "public" && { network: space?.name }), ...b.set }], byId: user.id, held: true });
    if (results[0]!.result === "rejected") throw createError({ statusCode: 400, statusMessage: results[0]!.why[0] ?? "That can't be saved." });
    return results[0]!.why;
  }, { timeout: 120_000 });
  await recordActivity(event, { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, fields: [...new Set([...Object.keys(b.set).flatMap((k) => (k === "fields" ? Object.keys(b.set.fields!) : [k])), ...b.release])] } });
  return { ok: true, why };
});
