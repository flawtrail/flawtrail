import { z } from "zod";
import { apiChanges, apiDocuments, apiVersions, originalApiDocument } from "../../../../utils/inventory/api-documents";
import { routesShown } from "../../../../utils/inventory/route-history";
import { apiComparison } from "../../../../utils/agent-inventory-schemas";

const number = z.coerce.number().int().positive().max(2147483647);
const apiId = apiComparison.shape.apiId;
const query = z.discriminatedUnion("part", [
  z.object({ part: z.literal("list") }),
  z.object({ part: z.literal("versions"), apiId, before: number.optional() }),
  z.object({ part: z.literal("download"), apiId, version: number }),
  apiComparison.extend({ part: z.literal("diff"), from: number, to: number, page: number.default(1) }),
]);

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event), "inside");
  if (user.kind !== "human" || user.tokenId || !(await routesShown(asset.customerId))) throw sayError(403, "role");
  setHeader(event, "Cache-Control", "private, no-store");
  const q = queryValid(event, query);
  switch (q.part) {
    case "list": return apiDocuments(asset.id);
    case "versions": return apiVersions(asset.id, q.apiId, q.before);
    case "diff": return apiChanges(asset.id, q);
    case "download": return originalApiDocument(event, user, asset, q.apiId, q.version);
  }
});
