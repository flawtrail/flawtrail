import type { TokenRight } from "@flawtrail/core";
import { ANY_INVENTORY, OWN_INVENTORY, reaches } from "@flawtrail/core/inventory";
import { count, json, type Db } from "@flawtrail/db";
import { sourceFor, withRules } from "@flawtrail/db/inventory";
import { customerScope, inInventory, inventoryCustomers } from "./access";
import { mayGiveInventory } from "./agent-rights";
import type { SessionUser } from "./auth";
import { inventoryMay } from "./inventory";
import { sayError } from "./say";

// Whose asset inventory a key or a connected app is let in to. That is chosen when it is made, beside its rights:
// some customers, the organisation's own, or all that whoever gives it can open. It never opens more than they can
// (inInventories in auth.ts), and what an engagement opens has nothing to do with it.

const INVENTORY_RIGHTS = ["inventory", "inventory_read"] as const satisfies readonly TokenRight[];
export const opensInventory = (rights: readonly string[]): boolean => INVENTORY_RIGHTS.some((r) => rights.includes(r));

/** What is kept of the choice: nothing without a right to use it, and "*" alone when it is all of them. */
export const whoseInventories = (rights: readonly string[], of: readonly string[]): string[] => (!opensInventory(rights) ? [] : of.includes(ANY_INVENTORY) ? [ANY_INVENTORY] : [...new Set(of)]);

/** The source that this program is in the inventory. */
export const agentSourceKey = (programId: string) => `agent:${programId}`;

/** Refuses what this person can't give. `programId`: the agent it is for, or whose own key it is. Null for one that is made now. */
export async function checkInventories(me: SessionUser, rights: readonly TokenRight[], of: readonly string[], programId: string | null): Promise<void> {
  if (!opensInventory(rights)) return;
  if (INVENTORY_RIGHTS.some((r) => rights.includes(r) && !mayGiveInventory(me, r))) throw sayError(403, "agent.youMayNotInventory");
  const whose = whoseInventories(rights, of);
  if (!whose.length) throw sayError(400, "agent.chooseInventory");
  const ids = whose.filter((id) => id !== ANY_INVENTORY && id !== OWN_INVENTORY);
  const open = await count(db.Customer.where((c) => c.id.in(ids)).where({ archived: false }).where(inventoryCustomers(me)));
  if (open !== ids.length || (whose.includes(OWN_INVENTORY) && !inInventory(me, null))) throw sayError(409, "agent.inventoriesChanged");

  // An administrator let it decide things by itself, or said whose inventory it reaches. For others that is up to them again.
  if (!programId || !rights.includes("inventory") || inventoryMay(me).manage) return;
  const source = await db.InventorySource.where({ key: agentSourceKey(programId) }).first();
  if (!source) return;
  const { may } = withRules(source);
  const trusted = may.leads.length > 0 || [may.creates, may.exposure, may.tags, may.others, ...Object.values(may.fields)].includes("auto");
  if ((trusted || may.chosen) && !whose.every((id) => reachesAll(may.customers, id))) throw sayError(403, trusted ? "agent.trustedElsewhere" : "agent.chosenElsewhere");
}
const reachesAll = (customers: readonly string[], id: string) => customers.includes(ANY_INVENTORY) || customers.includes(id);

/**
 * Lets the program in as a source, for the same customers. It is there from the moment its key is, so that somebody can say what
 * it may do without asking before it sends anything. Until then what is new waits for review.
 */
export async function letSourceIn(tx: Db, program: { id: string; name: string }, rights: readonly string[], of: readonly string[]): Promise<void> {
  if (!rights.includes("inventory")) return;
  const whose = whoseInventories(rights, of);
  const { id, may } = await sourceFor(tx, "agent", agentSourceKey(program.id), program.name, { customers: whose });
  if (whose.every((w) => reachesAll(may.customers, w))) return;
  await tx.InventorySource.where({ id }).updateFirst({ rules: json({ ...may, customers: whoseInventories(rights, [...may.customers, ...whose]) }) });
}

export interface InventoryChoices {
  /** Adding to it, and reading it: what they can let a program do. */
  add: boolean;
  read: boolean;
  /** The organisation's own can be chosen. */
  own: boolean;
  customers: { id: string; key: string; name: string }[];
}
/** What somebody can choose there. */
export async function inventoryChoices(me: SessionUser): Promise<InventoryChoices> {
  const [add, read] = [mayGiveInventory(me, "inventory"), mayGiveInventory(me, "inventory_read")];
  if (!add && !read) return { add, read, own: false, customers: [] };
  return { add, read, own: inInventory(me, null), customers: await db.Customer.where({ archived: false }).where(inventoryCustomers(me)).orderBy((c) => c.name.asc()).limit(2000).select("id", "key", "name").all() };
}

/** Whose inventories a key opens, for whoever reads a list of keys. */
export interface InventoriesOfKey {
  all: boolean;
  own: boolean;
  /** The names of those the reader can know of, and how many others there are. */
  customers: string[];
  beyond: number;
}
/** Looks up the names for a whole list at once. Null for a key that has no right to any. */
export async function inventoriesFor(reader: SessionUser, lists: { rights: readonly string[]; inventoryOf: readonly string[] }[]): Promise<(key: { rights: readonly string[]; inventoryOf: readonly string[] }) => InventoriesOfKey | null> {
  const ids = [...new Set(lists.flatMap((k) => k.inventoryOf))];
  const [there, known] = ids.length
    ? await Promise.all([db.Customer.where((c) => c.id.in(ids)).select("id").all(), db.Customer.where((c) => c.id.in(ids)).where(customerScope(reader)).orderBy((c) => c.name.asc()).select("id", "name").all()])
    : [[], []];
  return ({ rights, inventoryOf: of }) => {
    if (!opensInventory(rights)) return null;
    const customers = known.filter((c) => of.includes(c.id)).map((c) => c.name);
    return { all: of.includes(ANY_INVENTORY), own: reaches(of, null), customers, beyond: there.filter((c) => of.includes(c.id)).length - customers.length };
  };
}
