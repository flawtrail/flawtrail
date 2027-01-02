import { z } from "zod";
import { offerOf, requireScope } from "../../../../utils/inventory/scope";

const query = z.object({ target: z.string().max(600).optional() });

/** What the inventory knows about the targets in scope, beside what stands here. For one target, or all of them. */
export default defineEventHandler(async (event) => {
  const { target } = queryValid(event, query);
  const s = await requireScope(event, param(event), "manage");
  const { engagement } = s;
  return {
    customer: engagement.customerId ? ((await db.Customer.where({ id: engagement.customerId }).select("name").first())?.name ?? null) : null,
    targets: await offerOf(s, target === undefined ? undefined : [target]),
  };
});
