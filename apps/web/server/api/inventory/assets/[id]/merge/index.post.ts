import { mergeAssets } from "@flawtrail/db/inventory";
import { z } from "zod";
import { otherOf } from "../../../../../utils/inventory/merge";
import { orSay } from "../../../../../utils/inventory/settings";

const body = z.object({ with: z.string().min(1).max(64), keep: z.enum(["this", "other"]).default("this") });

/** Makes one asset of two. It can be undone from the history of the one that stays. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event), "review");
  const b = await readValid(event, body);
  const other = await otherOf(user, asset, b.with);
  const [kept, gone] = b.keep === "this" ? [asset, other] : [other, asset];
  const { mergeId } = await orSay(mergeAssets(db, kept.id, gone.id, await byPerson(user)));
  await recordActivity(event, { actor: user, action: "merged_assets", entityType: "inventory", entityId: kept.id, metadata: { name: kept.key, with: gone.key } });
  return { id: kept.id, mergeId };
});
