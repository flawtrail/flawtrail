import { reviewFilters, reviewIds } from "../../../utils/inventory/review";

/** All that fit the filters, also those on other pages, with what can be answered to each. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "review");
  const f = queryValid(event, reviewFilters);
  return reviewIds(user, await requireInventoryOf(user, f.customer), f);
});
