import { ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, appliesTo, isNothing, type AssetReport, type AssetType } from "@flawtrail/core/inventory";
import { assetFields } from "@flawtrail/db/inventory";

/**
 * Refuses what a person leaves empty although the settings ask for it: on a new asset all that has no default, on one
 * that is there only what they empty. A scanner is never refused for it, because an asset with a gap is better than none.
 */
export async function assertFilledIn(type: AssetType, set: Partial<Pick<AssetReport, "owner" | "team" | "environment" | "fields">>, isNew: boolean): Promise<void> {
  const given: Record<string, unknown> = { [OWNER_FIELD]: set.owner, [TEAM_FIELD]: set.team, [ENVIRONMENT_FIELD]: set.environment, ...set.fields };
  const empty = (await assetFields(db)).filter((d) => d.required && appliesTo(d, type) && (isNew ? isNothing(given[d.key]) && isNothing(d.preset) : given[d.key] !== undefined && isNothing(given[d.key])));
  if (empty.length) throw sayError(400, "inventory.leftEmpty", { fields: empty.map((d) => d.label).join(", ") });
}
