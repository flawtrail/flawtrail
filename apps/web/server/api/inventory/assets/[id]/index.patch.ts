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
  // From where it can be reached is one answer when a person gives it: the new one takes the place of the one before.
  if (b.set.exposure) b.release.push("exposure");
  if (b.release.length)
    await db.transaction(async (tx) => {
      await lockInventory(tx, asset.customerId);
      await release(tx, asset.id, b.release, by);
    });
  let why: string[] = [];
  if (Object.keys(b.set).length) {
    const space = await db.InventorySpace.where({ id: asset.spaceId }).select("name", "kind").first();
    const { results } = await takeIn(db, { source: await byHand(db), customerId: asset.customerId, assets: [{ type: asset.type, value: asset.key, ...(space?.kind !== "public" && { network: space?.name }), ...b.set }], byId: user.id, held: true });
    why = results[0]!.why;
    if (results[0]!.result === "rejected") throw createError({ statusCode: 400, statusMessage: why[0] ?? "That can't be saved." });
  }
  await recordActivity(event, { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, fields: [...new Set([...Object.keys(b.set).flatMap((k) => (k === "fields" ? Object.keys(b.set.fields!) : [k])), ...b.release])] } });
  return { ok: true, why };
});
