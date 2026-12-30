import { orderFields } from "@flawtrail/db/inventory";
import { z } from "zod";

const body = z.object({ ids: z.array(z.string().max(64)).max(500) });

export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const { ids } = await readValid(event, body);
  await orderFields(db, ids);
  await recordActivity(event, { actor: user, action: "updated_field", entityType: "field", metadata: { entity: "asset", reordered: ids.length } });
  return { ok: true };
});
