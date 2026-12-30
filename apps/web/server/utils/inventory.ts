import { ASSET_STATES, ENVIRONMENT_FIELD, EXPOSURES, OWNER_FIELD, OWN_INVENTORY, TEAM_FIELD, domainKey, hiddenTypes, isAssetType, isWho, parseIp, parseNetwork, type AssetField, type AssetType } from "@flawtrail/core/inventory";
import { and, contains, everything, hasAll, holds, inRanges, isEmpty, not, nothing, or, startsWith, type On, type Row, type Where } from "@flawtrail/db";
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
  /** Take what they see with them as a file. People at a customer can be allowed to as well. */
  export: can(user, "inventory.export"),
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
export const SORTS = ["seen", "first", "address", "hostname", "exposure", "owner", "environment", "system", "provider", "region", "asn", "country", "os", "ports", "screenshot"] as const;

/** Several values with commas between them. A comma in one of them is written %2C: inFilter() in the app's utils/inventory.ts. */
const list = (max: number) =>
  z
    .string()
    .max(max * 80)
    .transform((s) => [...new Set(s.split(",").map((x) => x.trim().replace(/%(?:2C|25)/gi, decodeURIComponent)).filter(Boolean))].slice(0, max));
const days = z.coerce.number().int().min(1).max(3650).optional();
/**
 * The filters of the list. Several values of one are one or the other, and one that begins with ! is one that it mustn't have.
 * What they find is worked out in ./inventory/where.ts. The same ones are in the page's address, in a saved view and in what changes many at once.
 */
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
  /** By id, key or name. */
  system: list(20).optional(),
  /** Has an open port: 443, 443/udp or 8000-8999. With a service and software, all of them are one service. */
  port: list(20).optional(),
  service: list(20).optional(),
  /** nginx, "nginx 1.28", nginx>=1.3.9<1.25.4, and nginx? for a version that nobody knows: packages/core/src/inventory/versions.ts. An advisory can name many. */
  software: list(60).optional(),
  os: list(60).optional(),
  hostname: list(20).optional(),
  /** Who hosts them, where they are and whose network it is, anywhere. provider and region above are a place in the list beside it. */
  hosting: list(20).optional(),
  regions: list(20).optional(),
  country: list(20).optional(),
  asn: list(20).optional(),
  /** open, any, none, or how severe: critical. */
  finding: list(8).optional(),
  /** any or none. */
  screenshot: list(2).optional(),
  /** Who told of them. Two of these say what one source has and another one hasn't: ServiceNow,!Nmap. */
  source: list(20).optional(),
  /** Fields that the settings let one filter by, as JSON under their keys: { "rack": ["B12", "!B13"] }. People and groups as in owner. */
  fields: z.string().max(2000).optional(),
  state: z.enum([...ASSET_STATES, "any"]).optional(),
  /** Not seen for so many days. */
  stale: days,
  /** Seen, found and changed in the last so many days, and with a certificate that expires in the next so many. */
  seen: days,
  first: days,
  changed: days,
  expires: days,
  /** Names and addresses, and any of these filters in words: port:443 -tag:PCI web. packages/core/src/inventory/search.ts */
  q: z.string().trim().max(500).optional(),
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
export const isHosted = ({ internet: { space, ranges } }: ListRules): Where<"InventoryAsset"> => (a) => and(space ? a.spaceId.eq(space) : nothing(), ranges.length ? not(inRanges(a.ipKey, a.ipLast, ranges)) : everything());
/** Which of the fields that say who answers for an asset they see. */
export const ownersSeen = ({ fields }: ListRules): string[] => OWNERS.filter((o) => fields.has(o));

/** Something was one way and is another now. That it was found, or that somebody filled in what nobody knew, isn't one. */
export const isChange: Where<"InventoryChange"> = (c) => and(c.kind.notIn(["created", "filled"]), not(and(c.kind.eq("exposure"), holds(c.before, { level: "unknown" }))));
export const within = (n: { first: string; last: string }): Where<"InventoryAsset"> => (a) => and(a.ipKey.gte(n.first), a.ipLast.lte(n.last));
/** The views that are always there. Their names are in locales. */
export const USUAL_VIEWS: Record<string, Record<string, string>> = { exposed: { kind: "hosts", exposure: "exposed" }, unassigned: { kind: "hosts", owner: "none" }, changed: { kind: "hosts", changed: "7" } };

/** What the lists and forms call the built-in ones: environment has a column of its own on the asset. */
export const COLUMN_OF: Record<string, "environment"> = { [ENVIRONMENT_FIELD]: "environment" };
