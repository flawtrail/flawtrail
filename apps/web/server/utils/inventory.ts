import { ASSET_STATES, ENVIRONMENT_FIELD, EXPOSURES, OWNER_FIELD, OWN_INVENTORY, TEAM_FIELD, domainKey, hiddenTypes, isAssetType, isWho, parseIp, parseNetwork, type AssetField, type AssetType } from "@flawtrail/core/inventory";
import { and, contains, everything, hasAll, holds, isEmpty, not, nothing, or, startsWith, type On, type Row, type Where } from "@flawtrail/db";
import { assetFields, byHand, inventoryPolicy, keptOf, type By } from "@flawtrail/db/inventory";
import type { H3Event } from "h3";
import { z } from "zod";
import type { SessionUser } from "./auth";

// The asset inventory for a request: who may do what, and which assets a page asks for. Who sees which assets is decided
// in packages/db/src/access.ts, and what goes in is worked out in packages/db/src/inventory.

export const seesInventory = (user: SessionUser): boolean => !!user.inventory || can(user, "inventory.view") || can(user, "inventory.view_all");
/** What this person can do there. Everything is checked again where it is done. */
export const inventoryMay = (user: SessionUser) => ({
  edit: can(user, "inventory.edit") && !user.outside,
  /**
   * Put in what isn't there yet, by hand or from a file. Only for who sees all of it: an asset that is reported again is the same one,
   * so somebody who sees a part could give one they don't see to a system of their own, or find out that it is there.
   */
  add: can(user, "inventory.edit") && !user.outside && seesAllAssets(user),
  review: can(user, "inventory.review") && !user.outside,
  originals: can(user, "inventory.originals") && !user.outside,
  manage: can(user, "inventory.manage") && !user.outside && !user.customers,
  /** Notes, sources and what a source sent are for those who work here. */
  inside: !user.outside,
});
export type InventoryMay = ReturnType<typeof inventoryMay>;

export async function requireInventory(event: H3Event, need?: keyof InventoryMay): Promise<SessionUser> {
  const user = await requireUser(event);
  if (!seesInventory(user) && !(need === "manage" && inventoryMay(user).manage)) throw sayError(403, "role");
  if (need && !inventoryMay(user)[need]) throw sayError(403, "role");
  return user;
}

/** An asset they can see, or 404. One that was merged leads to the one it became. */
export async function requireAsset(event: H3Event, id: string, need?: keyof InventoryMay): Promise<{ user: SessionUser; asset: Row<"InventoryAsset"> }> {
  const user = await requireInventory(event, need);
  const mine = (one: string) => db.InventoryAsset.where({ id: one }).where(inventoryScope(user)).first();
  const found = await mine(id);
  // Whoever may not see the one it became isn't told about that one.
  const asset = found?.mergedIntoId ? await mine(await keptOf(db, id)) : found;
  if (!asset) throw sayError(404, "missing.asset");
  return { user, asset };
}

/** Whose inventory: the id of a customer, or "own". 404 when they aren't let in to it. */
export async function requireInventoryOf(user: SessionUser, customer: string): Promise<string | null> {
  const customerId = customer === OWN_INVENTORY ? null : customer;
  if (!inInventory(user, customerId)) throw sayError(404, "missing.inventory");
  if (customerId && !(await db.Customer.where({ id: customerId }).where(inventoryCustomers(user)).select("id").first())) throw sayError(404, "missing.customer");
  return customerId;
}

/** In whose name something is done by hand. */
export const byPerson = async (user: SessionUser): Promise<By> => ({ byId: user.id, sourceId: (await byHand(db)).id });

// ── What a list shows ──

/** The tabs of the list, and what is in them. */
export const LIST_KINDS = { hosts: ["ip", "host", "device"], networks: ["network"], domains: ["domain"], applications: ["application"] } as const satisfies Record<string, AssetType[]>;
export type ListKind = keyof typeof LIST_KINDS;
export const SORTS = ["seen", "first", "address", "hostname", "exposure", "owner", "environment", "provider"] as const;

/** Several values with commas between them. A comma in one of them is written %2C: inFilter() in the app's utils/inventory.ts. */
const list = (max: number) =>
  z
    .string()
    .max(max * 80)
    .transform((s) => [...new Set(s.split(",").map((x) => x.trim().replace(/%(?:2C|25)/gi, decodeURIComponent)).filter(Boolean))].slice(0, max));
/** The filters of the list. The same ones are in the page's address, in a saved view and in what changes many at once. */
export const filterSchema = z.object({
  kind: z.enum(Object.keys(LIST_KINDS) as [ListKind, ...ListKind[]]).optional(),
  type: list(8).optional(),
  /** A network of its own, by id, and a range in it. */
  space: z.string().max(64).optional(),
  net: z.string().max(60).optional(),
  /** Who hosts them and where. "none": nobody knows. In the public space the customer's own ranges aren't among them. */
  provider: z.string().max(80).optional(),
  region: z.string().max(80).optional(),
  /** Domains: under which one. */
  registered: z.string().max(253).optional(),
  exposure: list(4).optional(),
  /** user:<id>, group:<id>, name:<text> or none. */
  owner: list(20).optional(),
  tag: list(20).optional(),
  environment: list(20).optional(),
  system: z.string().max(64).optional(),
  /** Fields that the settings let one filter by, as JSON under their keys: { "rack": ["B12", "B13"] }. People and groups as in owner. */
  fields: z.string().max(2000).optional(),
  state: z.enum([...ASSET_STATES, "any"]).optional(),
  /** Not seen for so many days, and changed in the last so many. */
  stale: z.coerce.number().int().min(1).max(3650).optional(),
  changed: z.coerce.number().int().min(1).max(3650).optional(),
  /** Has an open port: 443, or 443/udp. */
  port: z.string().regex(/^\d{1,5}(?:\/(?:tcp|udp|sctp))?$/).optional(),
  q: z.string().trim().max(200).optional(),
});
export type Filters = z.output<typeof filterSchema>;
export const listSchema = filterSchema.extend({
  customer: z.string().min(1).max(64),
  sort: z.enum(SORTS).default("seen"),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  per: z.coerce.number().int().min(10).max(200).default(50),
});

/** Owner on a list is whoever answers for it, or the team that does. */
export const OWNERS = [OWNER_FIELD, TEAM_FIELD];
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

/** What the settings leave out of the lists of an inventory, and which fields this person sees. */
export interface ListRules {
  hidden: AssetType[];
  fields: ReadonlyMap<string, AssetField>;
  /** The space of the public addresses, and the customer's own ranges in it that this person sees. */
  internet: { space: string | null; ranges: { first: string; last: string }[] };
}
export async function listRules(user: SessionUser, customerId: string | null): Promise<ListRules> {
  const [policy, defs, internet] = await Promise.all([inventoryPolicy(db, customerId), assetFields(db), db.InventorySpace.where({ customerId, kind: "public" }).select("id").first()]);
  const hidden = hiddenTypes(policy);
  const nets = internet && !hidden.includes("network")
    ? await db.InventoryAsset.where(inventoryScope(user)).where({ spaceId: internet.id, type: "network", state: "active" }).where((a) => a.mergedIntoId.isNull()).orderBy([(a) => a.ipKey.asc(), (a) => a.prefix.asc()]).select("ipKey", "ipLast").all()
    : [];
  const ranges: ListRules["internet"]["ranges"] = [];
  // A range in another one has nothing that the other one hasn't.
  for (const n of nets) if (!ranges.length || n.ipLast! > ranges.at(-1)!.last) ranges.push({ first: n.ipKey!, last: n.ipLast! });
  return { hidden, fields: new Map(defs.filter((d) => !user.outside || d.shared).map((d) => [d.key, d])), internet: { space: internet?.id ?? null, ranges } };
}
/** What stands under who hosts it: everything in the public space that isn't in one of the customer's own ranges. */
export const isHosted = ({ internet: { space, ranges } }: ListRules): Where<"InventoryAsset"> => (a) => and(space ? a.spaceId.eq(space) : nothing(), not(or(...ranges.map((n) => within(n)(a)))));
/** Which of the fields that say who answers for an asset they see. */
export const ownersSeen = ({ fields }: ListRules): string[] => OWNERS.filter((o) => fields.has(o));

/**
 * Assets of one inventory that fit these filters. Together with inventoryScope, never without. A filter on something
 * that they don't see finds nothing: how many it finds would tell them what is in it.
 */
export function assetsWhere(customerId: string | null, f: Filters, seen: ListRules): Where<"InventoryAsset"> {
  const rules: Where<"InventoryAsset">[] = [(a) => and(a.customerId.eq(customerId), a.mergedIntoId.isNull())];
  if (seen.hidden.length) rules.push((a) => a.type.notIn(seen.hidden));
  const types: AssetType[] = f.type?.filter(isAssetType) ?? (f.kind ? [...LIST_KINDS[f.kind]] : []);
  if (types.length) rules.push((a) => a.type.in(types));
  if (f.state !== "any") rules.push((a) => a.state.eq(f.state ?? "active"));
  const place: Where<"InventoryAsset">[] = [];
  if (f.space) place.push(f.provider && !f.net && f.space === seen.internet.space ? isHosted(seen) : (a) => a.spaceId.eq(f.space!));
  if (f.net) {
    const n = parseNetwork(f.net);
    place.push(n ? within(n) : nothing);
  }
  if (f.provider) place.push((a) => a.provider.eq(f.provider === "none" ? "" : f.provider!));
  if (f.region !== undefined) place.push((a) => a.region.eq(f.region === "none" ? "" : f.region!));
  // Domains aren't in a network: those there are the ones that lead to an address in it. And the hosts of a domain are the addresses its names lead to.
  if (place.length) rules.push(f.kind === "domains" ? (a) => a.relationsFrom.some((r) => and(...now(r), r.to.some((t) => and(...place.map((p) => p(t)))))) : (a) => and(...place.map((p) => p(a))));
  if (f.registered) {
    const name = domainKey(f.registered) ?? "";
    rules.push(f.kind === "hosts" ? (a) => a.relationsTo.some((r) => and(...now(r), r.from.some((d) => and(d.type.eq("domain"), d.registered.eq(name))))) : (a) => a.registered.eq(name));
  }
  const exposure = f.exposure?.filter((e) => (EXPOSURES as readonly string[]).includes(e));
  if (exposure?.length) rules.push((a) => a.exposure.in(exposure));
  if (f.owner?.length) {
    const owners = ownersSeen(seen);
    rules.push((a) => (owners.length ? or(whoIn(f.owner!, owners)(a), f.owner!.includes("none") ? a.contacts.none((c) => c.field.in(owners)) : nothing()) : nothing()));
  }
  for (const tag of f.tag ?? []) rules.push((a) => (tag === "none" ? and(isEmpty(a.tags), isEmpty(a.inheritedTags)) : or(hasAll(a.tags, [tag]), hasAll(a.inheritedTags, [tag]))));
  if (f.environment?.length) rules.push((a) => (seen.fields.has(ENVIRONMENT_FIELD) ? a.environment.in(f.environment!.map((e) => (e === "none" ? "" : e))) : nothing()));
  if (f.system) rules.push((a) => (f.system === "none" ? a.systemId.isNull() : a.systemId.eq(f.system!)));
  for (const [key, values] of Object.entries(fieldsIn(f.fields))) {
    const field = seen.fields.get(key);
    if (!field?.filterable) rules.push(nothing);
    else if (isWho(field.type)) rules.push(whoIn(values.map(String), [key]));
    // One of several values in it, or the only one.
    else rules.push((a) => or(...values.flatMap((v) => [holds(a.fields, { [key]: v }), holds(a.fields, { [key]: [v] })])));
  }
  if (f.stale) rules.push((a) => a.lastSeenAt.lt(daysAgo(f.stale!)));
  if (f.changed) rules.push((a) => a.changes.some((c) => and(c.at.gte(daysAgo(f.changed!)), isChange(c))));
  if (f.port) {
    const [port, transport] = f.port.split("/");
    rules.push((a) => a.services.some((s) => and(s.port.eq(Number(port)), s.state.eq("open"), transport ? s.transport.eq(transport) : everything())));
  }
  if (f.q) rules.push(searched(f.q));
  return (a) => and(...rules.map((r) => r(a)));
}
/** One of these people or groups is in one of these fields: user:<id>, group:<id> or name:<text>. */
function whoIn(who: readonly string[], fields: string[]): Where<"InventoryAsset"> {
  const of = (kind: string) => who.filter((o) => o.startsWith(`${kind}:`)).map((o) => o.slice(kind.length + 1));
  const [users, groups, names] = [of("user"), of("group"), of("name")];
  return (a) => (users.length || groups.length || names.length ? a.contacts.some((c) => and(c.field.in(fields), or(c.userId.in(users), c.groupId.in(groups), c.name.in(names)))) : nothing());
}
/** A name that leads to an address, and still does. */
const now = (r: On<"InventoryRelation">) => [r.kind.eq("resolves_to"), r.endedAt.isNull()];
/** Something was one way and is another now. That it was found, or that somebody filled in what nobody knew, isn't one. */
export const isChange: Where<"InventoryChange"> = (c) => and(c.kind.notIn(["created", "filled"]), not(and(c.kind.eq("exposure"), holds(c.before, { level: "unknown" }))));
export const within = (n: { first: string; last: string }): Where<"InventoryAsset"> => (a) => and(a.ipKey.gte(n.first), a.ipLast.lte(n.last));
/** What stands in `fields`. Nothing that can be read means no filter, as with an old address. */
function fieldsIn(raw: string | undefined): Record<string, unknown[]> {
  try {
    const v: unknown = raw && JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const given = Object.entries(v).map(([k, x]) => [k, [x].flat().filter((y) => ["string", "number", "boolean"].includes(typeof y)).slice(0, 20)] as const);
    return Object.fromEntries(given.filter(([, x]) => x.length).slice(0, 10));
  } catch {
    return {};
  }
}

/** An address, a network, the beginning of an address, or a part of a name. */
export function searched(q: string): Where<"InventoryAsset"> {
  const ip = parseIp(q);
  if (ip) return (a) => or(a.key.eq(ip.text), and(a.type.eq("network"), a.ipKey.lte(ip.key), a.ipLast.gte(ip.key)));
  const net = q.includes("/") ? parseNetwork(q) : null;
  if (net) return within(net);
  if (/^[\d.]+$/.test(q) || /^[\da-f]*:[\da-f:]*$/i.test(q)) return (a) => startsWith(a.key, q.toLowerCase());
  return (a) => or(contains(a.names, q), contains(a.name, q), contains(a.hostname, q), contains(a.key, q));
}

/** The views that are always there. Their names are in locales. */
export const USUAL_VIEWS: Record<string, Record<string, string>> = { exposed: { kind: "hosts", exposure: "exposed" }, unassigned: { kind: "hosts", owner: "none" }, changed: { kind: "hosts", changed: "7" } };

/** What the lists and forms call the built-in ones: environment has a column of its own on the asset. */
export const COLUMN_OF: Record<string, "environment"> = { [ENVIRONMENT_FIELD]: "environment" };
