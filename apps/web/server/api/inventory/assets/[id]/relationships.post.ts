import { writeRelationship } from "../../../../utils/inventory/relationships";
import { changeRelationship } from "../../../../utils/inventory/relationship-input";

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  if (user.kind !== "human" || user.tokenId) throw sayError(403, "role");
  const { audit, ...result } = await writeRelationship(event, user, asset, await readValid(event, changeRelationship));
  if (audit) await recordActivity(event, audit);
  return result;
});
