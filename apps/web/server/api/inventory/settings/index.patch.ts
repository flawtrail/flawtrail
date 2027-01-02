import { POLICY_PARTS, type PolicyPart } from "@flawtrail/core/inventory";
import { policyImpact, savePolicy } from "@flawtrail/db/inventory";
import { z } from "zod";
import { orSay, settingsFor } from "../../../utils/inventory/settings";

const part = z.enum(POLICY_PARTS as unknown as [PolicyPart, ...PolicyPart[]]);
const body = z.object({
  /** null: for everybody. */
  customer: z.string().max(64).nullable(),
  /** Whole parts, each read and checked in packages/core/src/inventory/policy.ts. */
  set: z.partialRecord(part, z.unknown()).default({}),
  /** A customer: back to what holds for everybody. */
  reset: z.array(part).default([]),
  /** Says what would go because of it, and saves nothing. */
  preview: z.boolean().default(false),
});

export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const b = await readValid(event, body);
  const customerId = await settingsFor(b.customer);
  const change = { customerId, set: b.set, reset: customerId ? b.reset : [] };
  if (b.preview) return { changed: [] as PolicyPart[], impact: await orSay(policyImpact(db, change)) };
  const { changed } = await orSay(savePolicy(db, change));
  if (changed.length) {
    const customer = customerId ? await db.Customer.where({ id: customerId }).select("name").first() : null;
    await recordActivity(event, { actor: user, action: "updated_inventory_settings", entityType: "inventory", entityId: customerId, metadata: { ...(customer && { name: customer.name }), changed } });
  }
  return { changed, impact: null };
});
