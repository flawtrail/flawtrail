import { mergeFor, refShort, undoPreview } from "../../../../utils/inventory/merge";

/** What undoing a merge will do, and what stays as it is. Nothing is changed. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "review");
  const { merge, kept, gone } = await mergeFor(user, param(event));
  return { kept: refShort(kept), gone: refShort(gone), ...(await undoPreview(user, merge.id, await byPerson(user))) };
});
