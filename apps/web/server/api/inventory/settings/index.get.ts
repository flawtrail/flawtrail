import { POLICY_PARTS, effectivePolicy, ownParts, partOf, type Policy, type PolicyPart } from "@flawtrail/core/inventory";
import { ORG_POLICY, assetFields } from "@flawtrail/db/inventory";
import { z } from "zod";
import { settingsFor } from "../../../utils/inventory/settings";

const query = z.object({ customer: z.string().max(64).optional() });
const inParts = (p: Policy) => Object.fromEntries(POLICY_PARTS.map((part) => [part, partOf(p, part)])) as Record<PolicyPart, unknown>;

/** How the inventory works for everybody, or for one customer: what counts there, what the usual is, and what is its own. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event, "manage");
  const customer = await settingsFor(queryValid(event, query).customer);
  const [rows, customers, fields] = await Promise.all([
    db.InventoryPolicy.select("id", "data", "updatedAt").all(),
    db.Customer.where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "key", "name").all(),
    assetFields(db),
  ]);
  const of = (id: string) => rows.find((r) => r.id === id)?.data;
  const own = customer ? ownParts(of(customer)) : [];
  return {
    customer,
    /** By part: history, tags, types.ip. */
    policy: inParts(effectivePolicy(of(ORG_POLICY), customer ? of(customer) : undefined)),
    usual: inParts(effectivePolicy(of(ORG_POLICY))),
    own,
    /** Those with something of their own say what. */
    customers: customers.map((c) => ({ ...c, own: ownParts(of(c.id)) })),
    fields: fields.map((f) => ({ key: f.key, label: f.label, type: f.type, appliesTo: f.appliesTo as string[], shared: f.shared })),
    may: { roles: can(user, "users.manage"), originals: inventoryMay(user).originals },
  };
});
