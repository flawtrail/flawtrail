import { undoMerge } from "@flawtrail/db/inventory";
import { mergeFor, undone } from "../../../../utils/inventory/merge";
import { orSay } from "../../../../utils/inventory/settings";

/** Makes two assets again of what was merged. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "review");
  const { merge, kept, gone } = await mergeFor(user, param(event));
  const { stays, lost } = await orSay(undoMerge(db, merge.id, await byPerson(user)));
  await recordActivity(event, { actor: user, action: "separated_assets", entityType: "inventory", entityId: kept.id, metadata: { name: kept.key, into: gone.key } });
  return { goneId: gone.id, ...(await undone(stays, lost)) };
});
