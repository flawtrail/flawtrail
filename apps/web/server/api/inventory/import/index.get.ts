import { z } from "zod";
import { UPLOAD_MAX, importFormats, networksOf } from "../../../utils/inventory/import";

/** What the import page offers: the formats, those of plugins too, and the networks that this customer has. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "edit");
  const customerId = await requireInventoryOf(user, queryValid(event, z.object({ customer: z.string().min(1).max(64) })).customer);
  return { formats: await importFormats(), networks: await networksOf(user, customerId), max: UPLOAD_MAX };
});
