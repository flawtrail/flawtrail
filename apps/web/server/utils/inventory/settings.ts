import { PERMISSION_GROUPS, type Permission } from "@flawtrail/core";
import { ANY_INVENTORY, OWN_INVENTORY, type FactKey, type SourceRules } from "@flawtrail/core/inventory";
import { InventoryError, SettingsError, assetFields, withRules, type Source } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";

/** What a role can allow in the inventory, in the order of the settings. */
export const INVENTORY_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.find((g) => g.permissions.includes("inventory.view"))!.permissions;

/** What the inventory refuses, said to whoever asked for it. */
export async function orSay<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof SettingsError && e.about) throw sayError(409, `inventory.${e.about}`, { count: e.count });
    if (e instanceof SettingsError || e instanceof InventoryError) throw createError({ statusCode: 400, statusMessage: e.message });
    throw e;
  }
}

/** The customer that settings are for. Null: for everybody. Whoever sets up the inventory does it for all of them. */
export async function settingsFor(customer: string | null | undefined): Promise<string | null> {
  if (!customer) return null;
  if (!(await db.Customer.where({ id: customer }).select("id").first())) throw sayError(404, "missing.customer");
  return customer;
}

/** What a source can say of an asset besides its fields, and what a rule can be about. */
export const SOURCE_FIELDS = ["hostname", "system", "provider", "region", "asn", "asnName", "country", "os"] as const satisfies readonly FactKey[];

/** A source whose rules are set for itself. What people do is always allowed, and findings and engagements have settings of their own. */
export async function sourceToSet(id: string): Promise<Source> {
  const source = await db.InventorySource.first({ id });
  if (!source) throw sayError(404, "missing.source");
  if (source.kind === "manual") throw sayError(409, "inventory.byHandStays");
  if (source.kind === "finding" || source.kind === "engagement") throw sayError(409, "inventory.setInEnrichment");
  return withRules(source);
}
/** Rules without customers and fields that aren't there any more. */
export async function rulesFor(rules: SourceRules): Promise<SourceRules> {
  const [customers, fields] = await Promise.all([db.Customer.where((c) => c.id.in(rules.customers)).select("id").all(), assetFields(db, { archived: true })]);
  const known = new Set<string>([...SOURCE_FIELDS, ...fields.map((f) => f.key)]);
  const theirs = new Set([OWN_INVENTORY, ...customers.map((c) => c.id)]);
  return {
    ...rules,
    customers: rules.customers.includes(ANY_INVENTORY) ? [ANY_INVENTORY] : [...new Set(rules.customers)].filter((c) => theirs.has(c)),
    leads: [...new Set(rules.leads)].filter((f) => known.has(f)),
    fields: Object.fromEntries(Object.entries(rules.fields).filter(([f]) => known.has(f))),
  };
}

/** Puts names in place of the ids of people, groups and systems, for the values that are given first. A system that this person can't open has none. */
export async function valueNames(user: SessionUser, values: readonly { value: unknown; system: boolean }[]): Promise<(value: unknown, system: boolean) => unknown> {
  const who = values.flatMap((v) => [v.value].flat()).filter((v): v is Record<string, string> => !!v && typeof v === "object");
  const systems = values.flatMap((v) => (v.system ? [v.value].flat() : [])).filter((v): v is string => typeof v === "string");
  const [people, groups, known] = await Promise.all([
    db.User.where((u) => u.id.in(who.flatMap((w) => w.user ?? []))).select("id", "name").all(),
    db.Group.where((g) => g.id.in(who.flatMap((w) => w.group ?? []))).select("id", "name").all(),
    db.System.where(systemScope(user)).where((s) => s.id.in(systems)).select("id", "name").all(),
  ]);
  const names = new Map([...people, ...groups, ...known].map((x) => [x.id, x.name]));
  const word = (v: unknown, system: boolean): unknown => {
    if (v && typeof v === "object") return names.get((v as { user?: string }).user ?? (v as { group?: string }).group ?? "") ?? (v as { name?: string }).name ?? "";
    return system && typeof v === "string" ? (names.get(v) ?? "") : v;
  };
  return (v, system) => (Array.isArray(v) ? v.map((x) => word(x, system)) : word(v, system));
}
