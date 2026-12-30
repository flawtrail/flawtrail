import { engagementGivesSchema } from "@flawtrail/core/inventory";
import { givingOf } from "@flawtrail/db/inventory";

/** What this engagement gives to the inventory, and what the settings let it give. Null where they let it give nothing. */
export default defineEventHandler(async (event) => {
  const { engagement } = await requireEngagement(event, param(event), "full");
  const own = engagementGivesSchema.catch({ findings: false, engagement: false, fields: [] }).parse(engagement.gives);
  const all = { customerId: engagement.customerId, lock: "", gives: {} };
  const [finding, scope, { fields }] = await Promise.all([givingOf(db, "finding", all), givingOf(db, "engagement", all), listRules(await requireUser(event), engagement.customerId)]);
  if (finding.mode === "off" && scope.mode === "off") return null;
  const can = [...new Set([...(finding.mode === "off" ? [] : finding.fields), ...(scope.mode === "off" ? [] : scope.fields)])];
  return { findings: finding.mode, engagement: scope.mode, fields: can.map((field) => ({ field, label: fields.get(field)?.label ?? "" })), own };
});
