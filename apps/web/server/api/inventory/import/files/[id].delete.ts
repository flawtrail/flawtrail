import { removeScanFile } from "@flawtrail/db/inventory";
import { uploaded } from "../../../../utils/inventory/import";

/** Somebody chose another file, or left. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  await removeScanFile(db, (await uploaded(user, param(event))).id);
  return { ok: true };
});
