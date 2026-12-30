import { z } from "zod";
import { receiveFile } from "../../../../utils/inventory/import";

/** Takes a file, as the body of the request, and says what it seems to be. It is deleted when it was imported, or after a day. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const { name } = queryValid(event, z.object({ name: z.string().min(1).max(300) }));
  await throttle(event, `inventory-file:${user.id}`, { limit: 200, windowMs: 10 * 60_000, lockMs: 60_000 });
  const bytes = await readRawBody(event, false);
  if (!bytes?.length) throw sayError(400, "inventoryFile.empty");
  return receiveFile(user, bytes, name);
});
