import { deleteField } from "@flawtrail/db/inventory";
import { orSay } from "../../../../../utils/inventory/settings";

/** Only one that nothing is in. The others go to the archive. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const field = await orSay(deleteField(db, param(event)));
  await recordActivity(event, { actor: user, action: "deleted_field", entityType: "field", entityId: field.id, metadata: { entity: "asset", key: field.key, label: field.label } });
  return { ok: true };
});
