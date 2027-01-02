import { review } from "../../../../utils/inventory/observations";
import { reviewObservation } from "../../../../utils/inventory/observation-input";

export default defineEventHandler(async event => {
  const { user, asset } = await requireAsset(event, param(event), "edit");
  const input = await readValid(event, reviewObservation);
  const result = await review(user, asset, input);
  await recordActivity(event, { actor: user, action: "updated_asset", entityType: "inventory", entityId: asset.id,
    metadata: { name: asset.key, observationId: input.observationId, observationAction: input.action } });
  return result;
});
