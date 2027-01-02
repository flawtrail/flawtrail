import { z } from "zod";
import { sourcesOnPage } from "../../../utils/inventory/sources";

/** Where this inventory gets what it knows from, and how that goes. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "inside");
  const customerId = await requireInventoryOf(user, queryValid(event, z.object({ customer: z.string().min(1).max(64) })).customer);
  return { items: await sourcesOnPage(user, customerId) };
});
