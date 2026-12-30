import { parseNetwork } from "@flawtrail/core/inventory";
import { z } from "zod";
import { childrenOf } from "../../utils/inventory/tree";

const query = z.object({ customer: z.string().min(1).max(64), space: z.string().max(64), net: z.string().max(60) });

/** What is directly in a network. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const q = queryValid(event, query);
  const customerId = await requireInventoryOf(user, q.customer);
  const net = parseNetwork(q.net);
  if (!net) throw createError({ statusCode: 400, statusMessage: "net: send a network such as 10.42.0.0/16." });
  return { items: await childrenOf(user, customerId, q.space, net) };
});
