import { z } from "zod";
import { filterSchema, listRules, ownersSeen } from "../../utils/inventory";
import { facetOf } from "../../utils/inventory/facets";
import { countAssets, listAssets } from "../../utils/inventory/list";
import { foundOn } from "../../utils/inventory/where";

/** So many are shown and can be chosen here. The list has all of them. */
const SHOWN = 100;
const query = filterSchema.pick({ software: true, os: true, port: true, service: true }).extend({ customer: z.string().min(1).max(64) }).refine((q) => q.software?.length || q.os?.length);

/** Which hosts run some software, for somebody with an advisory in front of them: how many, open to the internet or not, whose they are, and what was found on each. */
export default defineEventHandler(async (event) => {
  const user = await requireInventory(event);
  const { customer, ...said } = queryValid(event, query);
  const customerId = await requireInventoryOf(user, customer);
  const seen = await listRules(user, customerId);
  const q = { ...said, kind: "hosts" as const };
  const owned = !!ownersSeen(seen).length;
  const [{ items, total }, exposure, owners, nobodys] = await Promise.all([
    listAssets(user, customerId, { ...q, customer, sort: "exposure", page: 1, per: SHOWN }, { seen }),
    facetOf(user, customerId, "exposure", q, { seen }),
    facetOf(user, customerId, "owner", q, { most: 5, seen }),
    owned ? countAssets(user, customerId, { ...q, owner: ["none"] }, seen) : 0,
  ]);
  const found = await foundOn(items.map((a) => a.id), q, seen);
  const many = (level: string) => exposure.items.find((e) => e.value === level)?.count ?? 0;
  return {
    total,
    exposed: many("exposed"),
    unknown: many("unknown"),
    /** Null when owners aren't kept here, or aren't for this person. */
    owners: owned ? { most: owners.items.map((o) => ({ name: o.label, count: o.count })), more: owners.more, nobody: nobodys } : null,
    items: items.map(({ id, type, key, name, hostname, exposure: level, owner, os }) => ({ id, type, key, name: hostname || (name === key ? "" : name), exposure: level, owner: owner?.name ?? "", os, found: found.get(id) ?? [] })),
  };
});
