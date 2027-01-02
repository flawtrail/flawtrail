import { logChange } from "@flawtrail/db/inventory";
import { and } from "@flawtrail/db";
import { assertMayShare, assertPlace, imageAbout, requireImage } from "../../../utils/inventory/images";
import { z } from "zod";

const body = z.object({
  ...Object.fromEntries(Object.entries(imageAbout.shape).map(([k, s]) => [k, s.unwrap().optional()])) as { [K in keyof typeof imageAbout.shape]: z.ZodOptional<ReturnType<(typeof imageAbout.shape)[K]["unwrap"]>> },
  /** The one that stands for the asset. */
  primary: z.boolean().optional(),
  /** Also for those outside the team who may see the asset. */
  shared: z.boolean().optional(),
  /** They looked at it, and nothing in it has to be hidden. */
  checked: z.boolean().default(false),
});

export default defineEventHandler(async (event) => {
  const { user, image, asset } = await requireImage(event, "edit");
  const { shared, checked, primary, capturedAt, ...about } = await readValid(event, body);
  await assertPlace(asset.id, about);
  if (shared && image.visibility !== "shared") await assertMayShare(image, asset.customerId, checked);
  const by = await byPerson(user);
  await db.transaction(async (tx) => {
    if (primary) await tx.InventoryImage.where((i) => and(i.assetId.eq(asset.id), i.id.neq(image.id), i.primary.eq(true))).updateAndCount({ primary: false });
    // What they looked at is what is shared: not a copy that somebody changed meanwhile.
    const n = await tx.InventoryImage.where({ id: image.id, ...(shared && { redactedId: image.redactedId }) }).updateAndCount({
      ...about,
      ...(primary !== undefined && { primary }),
      ...(capturedAt !== undefined && { capturedAt: capturedAt ? new Date(capturedAt) : null }),
      ...(shared !== undefined && { visibility: shared ? "shared" : "internal" }),
    });
    if (!n) throw sayError(409, "inventory.changedMeanwhile");
    if (shared !== undefined && shared !== (image.visibility === "shared")) await logChange(tx, asset, by, "image", shared ? "shared" : "unshared", null, image.caption || null);
  });
  await recordActivity(event, { actor: user, action: "changed_asset_image", entityType: "inventory", entityId: asset.id, metadata: { name: asset.key, ...(shared !== undefined && { shared }) } });
  return { ok: true };
});
