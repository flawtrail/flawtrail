import { z } from "zod";
import { filterSchema, listRules } from "../../utils/inventory";
import { facetOf, type Facet } from "../../utils/inventory/facets";

const query = filterSchema.omit({ q: true }).extend({ customer: z.string().min(1).max(64), like: z.string().trim().min(2).max(120) });
/** Where a word that somebody writes can be a value. Addresses and names are what the search itself looks through. */
const IN = ["tag", "owner", "system", "service", "software", "hosting", "environment"] as const satisfies readonly Facet[];
const EACH = 3;

/** What a word in the search box can mean as a filter, with how many assets it would leave. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer, like, ...q } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, customer);
  const seen = await listRules(user, customerId);
  const found = await Promise.all(IN.map(async (of) => (await facetOf(user, customerId, of, { ...q, [of]: undefined }, { like, most: EACH, seen })).items.map((v) => ({ filter: of, ...v }))));
  return { items: found.flat() };
});
