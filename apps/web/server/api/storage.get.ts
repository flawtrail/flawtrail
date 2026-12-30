import { storageUse } from "@flawtrail/db";

// What takes up space, and how much is left.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  return storageUse(db);
});
