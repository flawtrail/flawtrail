import { ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD, parseNetwork, typePolicy } from "@flawtrail/core/inventory";
import { and, only, or, sql } from "@flawtrail/db";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import { z } from "zod";
import { countAssets } from "../../utils/inventory/list";
import { bulksOf } from "../../utils/inventory/targets";
import { roomIn } from "../../utils/inventory/tree";
import { assetsFor } from "../../utils/inventory/where";

const query = filterSchema.pick({ space: true, net: true, provider: true, region: true, registered: true }).extend({ customer: z.string().min(1).max(64) });

/** What is known in this part of the inventory, before any filters: for the heading, and for which tabs there are. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer, ...q } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, customer);
  const net = q.net ? parseNetwork(q.net) : null;
  if (q.net && !net) throw sayError(400, "inventory.badNetwork");
  const seen = await listRules(user, customerId);
  // Domains and hosts are in a place in other ways, so then those are asked for one by one.
  const apart = !!(q.space || q.net || q.provider || q.region || q.registered);
  const [kinds, domainsThere, hostsUnder, policy, space, asset, working] = await Promise.all([
    db.rows(sql`SELECT type, count(*)::int AS n FROM ${only("InventoryAsset", await assetsFor(user, customerId, q, seen))} GROUP BY 1`, { type: "text", n: "int" }),
    apart ? countAssets(user, customerId, { ...q, kind: "domains" }, seen) : null,
    q.registered ? db.rows(sql`SELECT type, count(*)::int AS n FROM ${only("InventoryAsset", await assetsFor(user, customerId, { ...q, kind: "hosts" }, seen))} GROUP BY 1`, { type: "text", n: "int" }) : null,
    inventoryPolicy(db, customerId),
    q.space ? db.InventorySpace.where({ id: q.space, customerId }).select("name", "kind").first() : null,
    net && q.space
      ? db.InventoryAsset.where(inventoryScope(user)).where((a) => and(a.spaceId.eq(q.space!), a.type.eq("network"), or(a.key.eq(net.text), a.key.eq(q.net!)), a.mergedIntoId.isNull())).select("id", "name", "key", "tags").first()
      : null,
    bulksOf(user, customerId),
  ]);
  const of = (kind: ListKind, rows = kinds) => rows.reduce((n, r) => n + ((LIST_KINDS[kind] as readonly string[]).includes(r.type) ? r.n : 0), 0);
  const owner = ownersSeen(seen).length > 0;
  const environment = seen.fields.has(ENVIRONMENT_FIELD);
  const columns = (type: "ip" | "domain" | "application") => typePolicy(policy, type).columns.filter((c) => (c !== "owner" || owner) && (c !== "environment" || environment));
  const none = (kind: ListKind) => LIST_KINDS[kind].every((t) => seen.hidden.includes(t));
  return {
    ips: (hostsUnder ?? kinds).find((r) => r.type === "ip")?.n ?? 0,
    hosts: of("hosts", hostsUnder ?? kinds),
    domains: domainsThere ?? of("domains"),
    applications: of("applications"),
    networks: of("networks"),
    space,
    /** What this person is changing here with the worker's hand. */
    working,
    room: net ? roomIn(net) : null,
    /** The network itself, when it is in the inventory. */
    named: asset ? { id: asset.id, name: asset.name === asset.key ? "" : asset.name, tags: asset.tags } : null,
    /** What the settings show in each list, and what else there is to show. */
    columns: { hosts: columns("ip"), domains: columns("domain"), applications: columns("application") },
    fields: [...seen.fields.values()].filter((d) => ![ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD].includes(d.key)).map((d) => ({ key: d.key, label: d.label, type: d.type, unit: d.unit, filterable: d.filterable })),
    /** What the settings suggest as tags, for whoever adds them. */
    suggested: policy.tags.suggested,
    /** What there is nothing of here, whatever is in the inventory: the settings leave it out, or it isn't for them. */
    without: { hosts: none("hosts"), domains: none("domains"), applications: none("applications"), networks: none("networks"), owner: !owner, environment: !environment },
  };
});
