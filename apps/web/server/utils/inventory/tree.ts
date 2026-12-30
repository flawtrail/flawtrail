import { capacity, hiddenTypes, keyLength, networkOfStart, nextPrefix, parseNetwork, providerName, within, type AssetType, type Network } from "@flawtrail/core/inventory";
import { and, asIs, everything, only, sql, type On, type Row, type Where } from "@flawtrail/db";
import { inventoryPolicy } from "@flawtrail/db/inventory";
import type { SessionUser } from "../auth";

// The networks beside the list. A range is kept as a range: what is between the ones somebody named is only counted, a
// step at a time, when somebody opens it.

export interface NetNode {
  /** 10.42.16.0/20 */
  net: string;
  /** Known addresses in it. */
  count: number;
  /** It was named, or came from a source: then it is an asset with a page of its own. */
  id: string | null;
  name: string;
  /** Whether there is something under it. */
  opens: boolean;
}
export interface SpaceNode {
  id: string;
  name: string;
  /** Known addresses in it, and with the hosts and devices that have none. */
  count: number;
  hosts: number;
  nets: NetNode[];
  /** Networks at the top that aren't among them. */
  more: number;
}
/** The most that one step gives. A network with more networks than that directly in it is searched instead. */
const MOST = 256;
/** And of what else stands there. The list says how many more there are. */
const MOST_HOSTED = 100;
const MOST_DOMAINS = 500;

type Named = Pick<Row<"InventoryAsset">, "id" | "key" | "name" | "ipKey" | "ipLast" | "prefix"> & { net: Network };
const named = (rows: Pick<Row<"InventoryAsset">, "id" | "key" | "name" | "ipKey" | "ipLast" | "prefix">[]): Named[] => rows.flatMap((r) => { const net = parseNetwork(r.key); return net ? [{ ...r, net }] : []; });
/** One inventory, and the kinds of asset that its settings leave out. */
interface Inventory {
  customerId: string | null;
  hidden: AssetType[];
}
const inventoryOf = async (customerId: string | null): Promise<Inventory> => ({ customerId, hidden: hiddenTypes(await inventoryPolicy(db, customerId)) });
const here = ({ customerId, hidden }: Inventory): Where<"InventoryAsset"> => (a) => and(a.customerId.eq(customerId), a.mergedIntoId.isNull(), a.state.eq("active"), a.type.notIn(hidden));
const label = (n: Named) => (n.name && n.name !== n.key ? n.name : "");

/** Only the outermost of them, in order. */
function outermost(all: Named[]): Named[] {
  const sorted = [...all].sort((a, b) => (a.ipKey! < b.ipKey! ? -1 : a.ipKey! > b.ipKey! ? 1 : a.prefix! - b.prefix!));
  const out: Named[] = [];
  // One that is in another comes right after it, or after others that are in it as well.
  for (const n of sorted) if (!out.length || !within(n.net, out.at(-1)!.net)) out.push(n);
  return out;
}

/** The sizes that addresses outside of every known network are put together by, for IPv4 and for IPv6. */
type Steps = readonly [v4: number, v6: number];
/**
 * How many known addresses are in each of these ranges, which are in order and don't overlap. With `steps`, also how many are in none of
 * them, by the network of that size they are in. Each address is looked at once, however many ranges there are.
 */
async function countIn(user: SessionUser, inventory: Inventory, spaceId: string, nets: Network[], { inside, steps }: { inside?: Network; steps?: Steps } = {}): Promise<{ counts: number[]; loose: Map<string, { net: Network; count: number }> }> {
  const loose = new Map<string, { net: Network; count: number }>();
  if (!nets.length && !steps) return { counts: [], loose };
  const [firsts, lasts] = [nets.map((n) => n.first), nets.map((n) => n.last)];
  const rows = await db.rows(
    sql`SELECT CASE WHEN known THEN i ELSE 0 END AS i, CASE WHEN NOT known THEN left(key, CASE WHEN key LIKE '4%' THEN ${keyLength(steps?.[0] ?? 0)}::int ELSE ${keyLength(steps?.[1] ?? 0)}::int END) ELSE '' END AS start, count(*)::int AS n
      FROM (SELECT key, i, COALESCE(key <= (${lasts}::text[])[i], false) AS known FROM (SELECT "ipKey" COLLATE "C" AS key, width_bucket("ipKey" COLLATE "C", ${firsts}::text[]) AS i
        FROM ${only("InventoryAsset", scoped(user, inventory, spaceId))} WHERE type = 'ip' ${inside ? sql`AND "ipKey" >= ${inside.first} AND "ipKey" <= ${inside.last}` : asIs("")}) x) y
      GROUP BY 1, 2 ORDER BY 1 DESC, 2 LIMIT ${nets.length + MOST_LOOSE}`,
    { i: "int", start: "text", n: "int" },
  );
  const counts = nets.map(() => 0);
  for (const r of rows) {
    if (r.i) counts[r.i - 1] = r.n;
    else if (steps) loose.set(r.start, { net: networkOfStart(r.start, steps[r.start.startsWith("4") ? 0 : 1]), count: r.n });
  }
  return { counts, loose };
}
/** The most networks at the top that are made up from addresses alone. */
const MOST_LOOSE = 20_000;
const scoped = (user: SessionUser, inventory: Inventory, spaceId: string): Where<"InventoryAsset"> => (a: On<"InventoryAsset">) => and(inventoryScope(user)(a), here(inventory)(a), a.spaceId.eq(spaceId));

/** What is directly in a range: the networks that are known there, and between them the next step down, such as the /20 in a /16. */
export const childrenOf = async (user: SessionUser, customerId: string | null, spaceId: string, range: Network): Promise<NetNode[]> => under(user, await inventoryOf(customerId), spaceId, range);
async function under(user: SessionUser, inventory: Inventory, spaceId: string, range: Network): Promise<NetNode[]> {
  const scope = scoped(user, inventory, spaceId);
  const inside = named(await db.InventoryAsset.where(scope).where((a) => and(a.type.eq("network"), a.ipKey.gte(range.first), a.ipLast.lte(range.last))).select("id", "key", "name", "ipKey", "ipLast", "prefix").all()).filter((n) => n.net.text !== range.text);
  const step = nextPrefix(range);
  // A network that is known stands at its own size. One that is smaller than the step is under the step that has it.
  const direct = outermost(step ? inside.filter((n) => n.prefix! <= step) : inside);
  const { counts, loose } = await countIn(user, inventory, spaceId, direct.map((d) => d.net), { inside: range, ...(step && { steps: [step, step] as const }) });
  if (step) for (const n of inside) {
    const start = n.ipKey!.slice(0, keyLength(step));
    if (n.prefix! > step && !loose.has(start) && !direct.some((d) => within(n.net, d.net))) loose.set(start, { net: networkOfStart(start, step), count: 0 });
  }
  return [
    ...direct.map((d, i) => ({ key: d.ipKey!, net: d.key, count: counts[i]!, id: d.id, name: label(d), opens: opens(d.net, inside) })),
    ...[...loose.values()].map((b) => ({ key: b.net.first, net: b.net.text, count: b.count, id: null, name: "", opens: opens(b.net, inside) })),
  ]
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .slice(0, MOST)
    .map(({ key: _, ...n }) => n);
}
const opens = (net: Network, named: Named[]) => nextPrefix(net) !== null || named.some((n) => n.net.text !== net.text && within(n.net, net));

/** What is open in the tree when a page comes: the way down to the chosen network, or the only one there is. Under the network's own key, "<space> <network>". */
export async function openTo(user: SessionUser, customerId: string | null, spaces: SpaceNode[], chosen: { space?: string; net?: string }): Promise<Record<string, NetNode[]>> {
  const inventory = await inventoryOf(customerId);
  const out: Record<string, NetNode[]> = {};
  const want = chosen.net ? parseNetwork(chosen.net) : null;
  for (const s of spaces) {
    let level = s.nets;
    if (!want || (chosen.space && chosen.space !== s.id)) {
      if (spaces.length === 1 && level.length === 1 && level[0]!.opens) out[`${s.id} ${level[0]!.net}`] = await under(user, inventory, s.id, parseNetwork(level[0]!.net)!);
      continue;
    }
    // Down to the chosen one, and one step into it.
    for (let depth = 0; depth < 12; depth++) {
      const on = level.find((n) => within(want, parseNetwork(n.net)!));
      if (!on?.opens) break;
      level = out[`${s.id} ${on.net}`] = await under(user, inventory, s.id, parseNetwork(on.net)!);
    }
  }
  return out;
}

/** The networks of a customer, from the top. `kinds`: how many of each type are in each of them. */
async function spacesOf(user: SessionUser, inventory: Inventory, kinds: Kinds): Promise<SpaceNode[]> {
  const spaces = await db.InventorySpace.where({ customerId: inventory.customerId, kind: "internal" }).orderBy([(s) => s.order.asc(), (s) => s.name.asc()]).select("id", "name").all();
  if (!spaces.length) return [];
  const out: SpaceNode[] = [];
  for (const s of spaces) {
    const here = kinds.filter((k) => k.space === s.id);
    // Somebody who sees only some systems isn't told of a network with nothing of theirs in it.
    if (here.length || seesAllAssets(user)) out.push({ ...s, count: sumOf(here, ["ip"]), hosts: sumOf(here, LIST_KINDS.hosts), ...(here.length ? await topOf(user, inventory, s.id, true) : { nets: [], more: 0 }) });
  }
  return out;
}
/** How many there are of each type in each space, of all inventories that this person sees, as for the numbers beside their names. */
export type Kinds = { customer: string | null; space: string; type: string; n: number }[];
export const kindsFor = (user: SessionUser, customerId?: string | null): Promise<Kinds> =>
  db.rows(
    sql`SELECT "customerId" AS customer, "spaceId" AS space, type, count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), customerId === undefined ? everything() : a.customerId.eq(customerId), a.mergedIntoId.isNull(), a.state.eq("active")))} GROUP BY 1, 2, 3`,
    { customer: "text?", space: "text", type: "text", n: "int" },
  );
const sumOf = (kinds: Kinds, types: readonly string[]) => kinds.reduce((n, k) => n + (types.includes(k.type) ? k.n : 0), 0);

/** The outermost networks of a space. With `loose`, addresses that aren't in one that is known are together by the /16 they are in, and what is known there is under it. */
async function topOf(user: SessionUser, inventory: Inventory, spaceId: string, loose: boolean): Promise<{ nets: NetNode[]; more: number }> {
  const all = named(await db.InventoryAsset.where(scoped(user, inventory, spaceId)).where({ type: "network" }).select("id", "key", "name", "ipKey", "ipLast", "prefix").limit(20_000).all());
  const roots = outermost(all);
  const known = await countIn(user, inventory, spaceId, roots.map((r) => r.net), loose ? { steps: LOOSE } : {});
  const steps = new Map([...known.loose].map(([start, s]) => [start, { ...s }]));
  const rows = roots.flatMap((r, i) => {
    // Smaller than the /16 it is in, and there are others in that one.
    const under = steps.get(r.ipKey!.slice(0, keyLength(LOOSE[r.net.family === 4 ? 0 : 1])));
    if (under) under.count += known.counts[i]!;
    return under ? [] : [{ range: r.net, net: r.key, id: r.id as string | null, name: label(r), count: known.counts[i]! }];
  });
  for (const s of steps.values()) rows.push({ range: s.net, net: s.net.text, id: null, name: "", count: s.count });
  rows.sort((a, b) => (a.range.first < b.range.first ? -1 : 1));
  return { nets: rows.slice(0, MOST).map(({ range, ...r }) => ({ ...r, opens: opens(range, all) })), more: Math.max(0, rows.length - MOST) };
}
const LOOSE: Steps = [16, 48];

export interface HostedNode {
  provider: string;
  /** Amazon AWS */
  name: string;
  region: string;
  count: number;
}
export interface DomainNode {
  domain: string;
  id: string | null;
  /** The names under it that are known, itself not counted. */
  count: number;
}
export interface Overview {
  spaces: SpaceNode[];
  /** Addresses on the internet: the customer's own ranges, and the others by who hosts them and where. More: ranges and providers that aren't among them, though they count. */
  public: { id: string | null; nets: NetNode[]; hosted: HostedNode[]; more: number; count: number };
  domains: DomainNode[];
  moreDomains: number;
  counts: Record<"hosts" | "networks" | "domains" | "applications", number>;
}

/** Everything beside the list, for one customer. */
export async function overviewOf(user: SessionUser, customerId: string | null, all?: Kinds): Promise<Overview> {
  const [seen, found] = await Promise.all([listRules(user, customerId), all ?? kindsFor(user, customerId)]);
  const kinds = found.filter((k) => k.customer === customerId && !(seen.hidden as string[]).includes(k.type));
  const inventory: Inventory = { customerId, hidden: seen.hidden };
  const every: Where<"InventoryAsset"> = (a) => and(inventoryScope(user)(a), here(inventory)(a));
  const pub = seen.internet.space;
  const [spaces, hosting, top, domains] = await Promise.all([
    spacesOf(user, inventory, kinds),
    // The same rule as in the list that a press on one of them opens, so that it has as many as this says.
    db.rows(
      sql`SELECT provider, region, count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(every(a), isHosted(seen)(a), a.type.in([...LIST_KINDS.hosts])))} GROUP BY 1, 2 ORDER BY sum(count(*)) OVER (PARTITION BY provider) DESC, 1, 3 DESC, 2`,
      { provider: "text", region: "text", n: "int" },
    ),
    pub ? topOf(user, inventory, pub, false) : { nets: [], more: 0 },
    db.rows(
      sql`SELECT registered, min(id) FILTER (WHERE key = registered) AS id, count(*) FILTER (WHERE key <> registered)::int AS n, count(*) OVER ()::int AS all FROM ${only("InventoryAsset", every)} WHERE type = 'domain' GROUP BY 1 ORDER BY 1 LIMIT ${MOST_DOMAINS}`,
      { registered: "text", id: "text?", n: "int", all: "int" },
    ),
  ]);
  const sum = (types: readonly string[]) => sumOf(kinds, types);
  // A provider has all its regions, or isn't there.
  const hosted = hosting.filter((h, i) => i < MOST_HOSTED || h.provider === hosting[MOST_HOSTED - 1]!.provider);
  const providers = (list: typeof hosting) => new Set(list.map((h) => h.provider)).size;
  return {
    spaces,
    public: { id: pub, nets: top.nets, hosted: hosted.map((h) => ({ provider: h.provider, name: providerName(h.provider), region: h.region, count: h.n })), more: top.more + providers(hosting) - providers(hosted), count: sumOf(kinds.filter((k) => k.space === pub), LIST_KINDS.hosts) },
    domains: domains.map((d) => ({ domain: d.registered, id: d.id, count: d.n })),
    moreDomains: (domains[0]?.all ?? 0) - domains.length,
    counts: { hosts: sum(LIST_KINDS.hosts), networks: sum(LIST_KINDS.networks), domains: sum(LIST_KINDS.domains), applications: sum(LIST_KINDS.applications) },
  };
}

/** How a range reads above the list: how many addresses it has room for, as text because IPv6 has more than a number can hold. */
export const roomIn = (net: Network): string => capacity(net).toString();
