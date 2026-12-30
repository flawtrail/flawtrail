import { capacity, hiddenTypes, keyLength, networkOfStart, nextPrefix, parseNetwork, providerName, within, type AssetType, type Network } from "@flawtrail/core/inventory";
import { and, only, sql, type On, type Row, type Sql, type Where } from "@flawtrail/db";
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

/** Only the outermost of them, or those directly under `in`. */
function outermost(all: Named[]): Named[] {
  const sorted = [...all].sort((a, b) => (a.ipKey! < b.ipKey! ? -1 : a.ipKey! > b.ipKey! ? 1 : a.prefix! - b.prefix!));
  const out: Named[] = [];
  for (const n of sorted) if (!out.some((o) => within(n.net, o.net))) out.push(n);
  return out;
}

/** How many known addresses are in each of these ranges, all in one question. */
async function countIn(user: SessionUser, inventory: Inventory, spaceId: string, nets: Network[]): Promise<number[]> {
  if (!nets.length) return [];
  const rows = await db.rows(
    sql`SELECT x.i::int AS i, count(*)::int AS n FROM unnest(${nets.map((_, i) => i)}::int[], ${nets.map((n) => n.first)}::text[], ${nets.map((n) => n.last)}::text[]) AS x(i, first, last)
      JOIN ${only("InventoryAsset", scoped(user, inventory, spaceId))} ON "InventoryAsset".type = 'ip' AND "InventoryAsset"."ipKey" >= x.first AND "InventoryAsset"."ipKey" <= x.last GROUP BY 1`,
    { i: "int", n: "int" },
  );
  const by = new Map(rows.map((r) => [r.i, r.n]));
  return nets.map((_, i) => by.get(i) ?? 0);
}
const scoped = (user: SessionUser, inventory: Inventory, spaceId: string): Where<"InventoryAsset"> => (a: On<"InventoryAsset">) => and(inventoryScope(user)(a), here(inventory)(a), a.spaceId.eq(spaceId));

/** What is directly in a range: the networks that are known there, and between them the next step down, such as the /20 in a /16. */
export const childrenOf = async (user: SessionUser, customerId: string | null, spaceId: string, range: Network): Promise<NetNode[]> => under(user, await inventoryOf(customerId), spaceId, range);
async function under(user: SessionUser, inventory: Inventory, spaceId: string, range: Network): Promise<NetNode[]> {
  const scope = scoped(user, inventory, spaceId);
  const inside = named(await db.InventoryAsset.where(scope).where((a) => and(a.type.eq("network"), a.ipKey.gte(range.first), a.ipLast.lte(range.last))).select("id", "key", "name", "ipKey", "ipLast", "prefix").all()).filter((n) => n.net.text !== range.text);
  const step = nextPrefix(range);
  const buckets = step ? await bucketsOf(user, inventory, spaceId, step, sql`"ipKey" >= ${range.first} AND "ipKey" <= ${range.last}`) : [];
  return nodes(user, inventory, spaceId, inside, step, buckets);
}
async function bucketsOf(user: SessionUser, inventory: Inventory, spaceId: string, step: number, where: Sql, most = MOST): Promise<{ net: Network; count: number }[]> {
  const rows = await db.rows(
    sql`SELECT left("ipKey", ${keyLength(step)}::int) AS start, count(*)::int AS n FROM ${only("InventoryAsset", scoped(user, inventory, spaceId))} WHERE type = 'ip' AND ${where} GROUP BY 1 ORDER BY 1 LIMIT ${most}`,
    { start: "text", n: "int" },
  );
  return rows.map((r) => ({ net: networkOfStart(r.start, step), count: r.n }));
}
async function nodes(user: SessionUser, inventory: Inventory, spaceId: string, inside: Named[], step: number | null, buckets: { net: Network; count: number }[]): Promise<NetNode[]> {
  // A network that is known stands at its own size. One that is smaller than the step is under the step that has it.
  const direct = outermost(step ? inside.filter((n) => n.prefix! <= step) : inside).slice(0, MOST);
  const steps = new Map(buckets.map((b) => [b.net.text, b]));
  if (step) for (const n of inside) if (n.prefix! > step) { const net = networkOfStart(n.ipKey!.slice(0, keyLength(step)), step); if (!steps.has(net.text)) steps.set(net.text, { net, count: 0 }); }
  const between = [...steps.values()].filter((b) => !direct.some((d) => within(b.net, d.net)));
  const counts = await countIn(user, inventory, spaceId, direct.map((d) => d.net));
  return [
    ...direct.map((d, i) => ({ key: d.ipKey!, net: d.key, count: counts[i]!, id: d.id, name: label(d), opens: opens(d.net, inside) })),
    ...between.map((b) => ({ key: b.net.first, net: b.net.text, count: b.count, id: null, name: "", opens: opens(b.net, inside) })),
  ]
    .sort((a, b) => (a.key < b.key ? -1 : 1))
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

/** The networks of a customer, from the top. */
async function spacesOf(user: SessionUser, inventory: Inventory): Promise<SpaceNode[]> {
  const spaces = await db.InventorySpace.where({ customerId: inventory.customerId, kind: "internal" }).orderBy([(s) => s.order.asc(), (s) => s.name.asc()]).select("id", "name").all();
  if (!spaces.length) return [];
  const counts = await db.rows(sql`SELECT "spaceId" AS id, count(*) FILTER (WHERE type = 'ip')::int AS n, count(*) FILTER (WHERE type = ANY(${[...LIST_KINDS.hosts]}::text[]))::int AS hosts FROM ${only("InventoryAsset", (a) => and(inventoryScope(user)(a), here(inventory)(a)))} WHERE "spaceId" = ANY(${spaces.map((s) => s.id)}::text[]) GROUP BY 1`, { id: "text", n: "int", hosts: "int" });
  const by = new Map(counts.map((c) => [c.id, c]));
  const out: SpaceNode[] = [];
  // Somebody who sees only some systems isn't told of a network with nothing of theirs in it.
  for (const s of spaces) if (by.has(s.id) || seesAllAssets(user)) out.push({ ...s, count: by.get(s.id)?.n ?? 0, hosts: by.get(s.id)?.hosts ?? 0, ...(by.has(s.id) ? await topOf(user, inventory, s.id, true) : { nets: [], more: 0 }) });
  return out;
}
/** The outermost networks of a space. With `loose`, addresses that aren't in one that is known are together by the /16 they are in, and what is known there is under it. */
async function topOf(user: SessionUser, inventory: Inventory, spaceId: string, loose: boolean): Promise<{ nets: NetNode[]; more: number }> {
  const all = named(await db.InventoryAsset.where(scoped(user, inventory, spaceId)).where({ type: "network" }).select("id", "key", "name", "ipKey", "ipLast", "prefix").limit(20_000).all());
  const roots = outermost(all);
  const outside = roots.length ? sql`NOT EXISTS (SELECT 1 FROM unnest(${roots.map((r) => r.ipKey!)}::text[], ${roots.map((r) => r.ipLast!)}::text[]) AS n(first, last) WHERE "ipKey" >= n.first AND "ipKey" <= n.last)` : sql`true`;
  const steps = loose ? (await Promise.all([bucketsOf(user, inventory, spaceId, 16, sql`"ipKey" LIKE '4%' AND ${outside}`, 20_000), bucketsOf(user, inventory, spaceId, 48, sql`"ipKey" LIKE '6%' AND ${outside}`, 20_000)])).flat() : [];
  const rows = [
    ...roots.filter((r) => !steps.some((s) => within(r.net, s.net))).map((r) => ({ range: r.net, net: r.key, id: r.id as string | null, name: label(r) })),
    ...steps.map((s) => ({ range: s.net, net: s.net.text, id: null, name: "" })),
  ].sort((a, b) => (a.range.first < b.range.first ? -1 : 1));
  const shown = rows.slice(0, MOST);
  const counts = await countIn(user, inventory, spaceId, shown.map((r) => r.range));
  return { nets: shown.map(({ range, ...r }, i) => ({ ...r, count: counts[i]!, opens: opens(range, all) })), more: rows.length - shown.length };
}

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
export async function overviewOf(user: SessionUser, customerId: string | null): Promise<Overview> {
  const seen = await listRules(user, customerId);
  const inventory: Inventory = { customerId, hidden: seen.hidden };
  const all: Where<"InventoryAsset"> = (a) => and(inventoryScope(user)(a), here(inventory)(a));
  const pub = seen.internet.space;
  const [spaces, kinds, hosting, top, domains] = await Promise.all([
    spacesOf(user, inventory),
    db.rows(sql`SELECT type, count(*)::int AS n, count(*) FILTER (WHERE "spaceId" = ${pub ?? ""})::int AS pub FROM ${only("InventoryAsset", all)} GROUP BY 1`, { type: "text", n: "int", pub: "int" }),
    // The same rule as in the list that a press on one of them opens, so that it has as many as this says.
    db.rows(
      sql`SELECT provider, region, count(*)::int AS n FROM ${only("InventoryAsset", (a) => and(all(a), isHosted(seen)(a), a.type.in([...LIST_KINDS.hosts])))} GROUP BY 1, 2 ORDER BY sum(count(*)) OVER (PARTITION BY provider) DESC, 1, 3 DESC, 2`,
      { provider: "text", region: "text", n: "int" },
    ),
    pub ? topOf(user, inventory, pub, false) : { nets: [], more: 0 },
    db.rows(
      sql`SELECT registered, min(id) FILTER (WHERE key = registered) AS id, count(*) FILTER (WHERE key <> registered)::int AS n, count(*) OVER ()::int AS all FROM ${only("InventoryAsset", all)} WHERE type = 'domain' GROUP BY 1 ORDER BY 1 LIMIT ${MOST_DOMAINS}`,
      { registered: "text", id: "text?", n: "int", all: "int" },
    ),
  ]);
  const sum = (types: readonly string[], n: "n" | "pub" = "n") => kinds.filter((k) => types.includes(k.type)).reduce((total, k) => total + k[n], 0);
  // A provider has all its regions, or isn't there.
  const hosted = hosting.filter((h, i) => i < MOST_HOSTED || h.provider === hosting[MOST_HOSTED - 1]!.provider);
  const providers = (list: typeof hosting) => new Set(list.map((h) => h.provider)).size;
  return {
    spaces,
    public: { id: pub, nets: top.nets, hosted: hosted.map((h) => ({ provider: h.provider, name: providerName(h.provider), region: h.region, count: h.n })), more: top.more + providers(hosting) - providers(hosted), count: sum(LIST_KINDS.hosts, "pub") },
    domains: domains.map((d) => ({ domain: d.registered, id: d.id, count: d.n })),
    moreDomains: (domains[0]?.all ?? 0) - domains.length,
    counts: { hosts: sum(LIST_KINDS.hosts), networks: sum(LIST_KINDS.networks), domains: sum(LIST_KINDS.domains), applications: sum(LIST_KINDS.applications) },
  };
}

/** How a range reads above the list: how many addresses it has room for, as text because IPv6 has more than a number can hold. */
export const roomIn = (net: Network): string => capacity(net).toString();
