import { scanOffer } from "../../../../utils/inventory/scans";

/** What the dialog offers beside the findings: null when hosts can't go to the asset inventory from here. */
export default defineEventHandler(async (event) => {
  const { user, engagement } = await requireEngagement(event, param(event), "write");
  return { inventory: can(user, "imports.run") ? await scanOffer(user, engagement.customerId) : null };
});
