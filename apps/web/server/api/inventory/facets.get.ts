import { z } from "zod";
import { filterSchema } from "../../utils/inventory";
import { FACETS, facetOf } from "../../utils/inventory/facets";

const query = filterSchema.extend({
  customer: z.string().min(1).max(64),
  /** Which filter: tag, or field:rack for a field of an administrator's own. */
  of: z.union([z.enum(FACETS), z.string().regex(/^field:[\w-]{1,64}$/).transform((s) => ({ field: s.slice(6) }))]),
  /** Only values with this in what they are called. */
  like: z.string().trim().max(120).default(""),
  most: z.coerce.number().int().min(1).max(1000).default(100),
});

/** The values of one filter, with how many assets of those that the other filters find have each. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer, of, like, most, ...q } = queryValid(event, query);
  return facetOf(user, await requireInventoryOf(user, customer), of, q, { like, most });
});
