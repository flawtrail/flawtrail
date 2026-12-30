import { z } from "zod";
import { listReview, reviewFilters } from "../../../utils/inventory/review";

/** What waits for somebody to decide in an inventory. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "review");
  const { page, ...f } = queryValid(event, reviewFilters.extend({ page: z.coerce.number().int().min(1).max(10_000).default(1) }));
  return listReview(user, await requireInventoryOf(user, f.customer), f, page);
});
