import { OWN_INVENTORY } from "@flawtrail/core/inventory";
import { findingHolds, givingOf } from "@flawtrail/db/inventory";
import { assetsOf } from "../../../../utils/inventory/findings";

/** The assets that this finding affects, as far as this person sees the inventory. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const { customerId } = a.engagement.engagement;
  const sees = seesInventory(a.user) && inInventory(a.user, customerId);
  const link = sees && a.canEdit;
  const update = link && findingHolds(a.finding, await givingOf(db, "finding", a.engagement.engagement));
  return { sees, may: { link, update }, /** Whose inventory it is about. */ customer: customerId ?? OWN_INVENTORY, items: sees ? await assetsOf(a.user, id) : [] };
});
