import { z } from "zod";
import { observations } from "../../../../utils/inventory/observations";
import { observationQuery } from "../../../../utils/inventory/observation-input";

const page = z.coerce.number().int().min(1).max(100000).default(1);
const query = observationQuery.extend({ page, historyPage: page });
export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event));
  setHeader(event, "Cache-Control", "private, no-store");
  return observations(user, asset.customerId, queryValid(event, query), asset);
});
