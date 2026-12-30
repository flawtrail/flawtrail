import { ENVIRONMENT_FIELD, parseNetwork, typePolicy } from "@flawtrail/core/inventory";
import { and, or } from "@flawtrail/db";
import { assetFields, inventoryPolicy } from "@flawtrail/db/inventory";
import { z } from "zod";
import { countAssets, sharedFields } from "../../utils/inventory/list";
import { roomIn } from "../../utils/inventory/tree";

const query = filterSchema.pick({ space: true, net: true, provider: true, region: true, registered: true }).extend({ customer: z.string().min(1).max(64) });

/** What is known in this part of the inventory, before any filters: for the heading, and for which tabs there are. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer, ...q } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, customer);
  const net = q.net ? parseNetwork(q.net) : null;
  if (q.net && !net) throw sayError(400, "inventory.badNetwork");
  const [ips, hosts, domains, applications, networks, policy, defs, shared, space, asset] = await Promise.all([
    countAssets(user, customerId, { ...q, type: ["ip"], kind: "hosts" }),
    countAssets(user, customerId, { ...q, kind: "hosts" }),
    countAssets(user, customerId, { ...q, kind: "domains" }),
    countAssets(user, customerId, { ...q, kind: "applications" }),
    countAssets(user, customerId, { ...q, kind: "networks" }),
    inventoryPolicy(db, customerId),
    assetFields(db),
    user.outside ? sharedFields() : null,
    q.space ? db.InventorySpace.where({ id: q.space, customerId }).select("name", "kind").first() : null,
    net && q.space
      ? db.InventoryAsset.where(inventoryScope(user)).where((a) => and(a.spaceId.eq(q.space!), a.type.eq("network"), or(a.key.eq(net.text), a.key.eq(q.net!)), a.mergedIntoId.isNull())).select("id", "name", "key", "tags").first()
      : null,
  ]);
  const columns = (type: "ip" | "domain" | "application") => typePolicy(policy, type).columns;
  return {
    ips,
    hosts,
    domains,
    applications,
    networks,
    space,
    room: net ? roomIn(net) : null,
    /** The network itself, when it is in the inventory. */
    named: asset ? { id: asset.id, name: asset.name === asset.key ? "" : asset.name, tags: asset.tags } : null,
    /** What the settings show in each list, and what else there is to show. */
    columns: { hosts: columns("ip"), domains: columns("domain"), applications: columns("application") },
    fields: defs.filter((d) => d.key !== ENVIRONMENT_FIELD && !OWNERS.includes(d.key) && (!shared || shared.has(d.key))).map((d) => ({ key: d.key, label: d.label, type: d.type, unit: d.unit })),
  };
});
