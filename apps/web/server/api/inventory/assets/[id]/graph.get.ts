import { z } from "zod";
import { assetGraph } from "../../../../utils/inventory/graph";
import { graphQuery } from "../../../../utils/inventory/graph-input";

const query = graphQuery.extend({
  hops: z.coerce.number().int().min(1).max(2).default(2),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event));
  setHeader(event, "Cache-Control", "private, no-store");
  return assetGraph(user, asset, queryValid(event, query));
});
