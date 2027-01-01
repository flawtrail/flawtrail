import { z } from "zod";
import { relationships } from "../../../../utils/inventory/relationships";
import { relationshipQuery } from "../../../../utils/inventory/relationship-input";

const query = relationshipQuery.extend({ page: z.coerce.number().int().min(1).max(100000).default(1) });

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event));
  setHeader(event, "Cache-Control", "private, no-store");
  return relationships(user, asset, queryValid(event, query));
});
