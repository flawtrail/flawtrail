import { type Edge, leads, type Node, preference, type Weakness, weaknessOf } from "./edges.ts";
import type { Issues, Severity } from "./issues.ts";
import { propose } from "./paths.ts";
import { isObject } from "./read.ts";
import { follow, type Hop, walkBack } from "./routes.ts";
import { isEverybodyId, isPrivilegedId, isSummitId } from "./sids.ts";
import { compare, oneLine, were, yes } from "./text.ts";

// The graph that someone saved with Export in BloodHound. It is what was on
// the screen: often one way from an account to Domain Admins, sometimes a
// search with hundreds of objects. What matters is the ways through it.

/** A handful to read. More of them say the same with other names. */
const MAX_PATHS = 5;
/** The most steps a path can have in Flawtrail. */
const MAX_STEPS = 30;

interface GraphNode extends Node {
  id: string;
  sid: string;
  owned: boolean;
}
export interface Graph {
  file: string;
  nodes: Map<string, GraphNode>;
  edges: Hop[];
}

const KINDS: Record<string, string> = { certtemplate: "template", enterpriseca: "ca", rootca: "pki", aiaca: "pki", ntauthstore: "pki" };
/** What every object in BloodHound is, next to what it really is. */
const GENERAL = new Set(["base", "azbase", "tag_tier_zero", "tag_owned", ""]);
const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** Null when this isn't a graph. The API of BloodHound wraps the same thing in "data". */
export function readGraph(doc: unknown, file: string): Graph | null {
  const g = isObject(doc) && isObject(doc.data) && !doc.nodes ? doc.data : doc;
  if (!isObject(g) || !isObject(g.nodes) || !Array.isArray(g.edges)) return null;
  const nodes = new Map<string, GraphNode>();
  for (const [id, n] of Object.entries(g.nodes)) if (isObject(n)) nodes.set(id, readNode(id, n));
  const edges: Hop[] = [];
  for (const e of g.edges as unknown[]) {
    if (!isObject(e)) continue;
    const [from, to, kind] = [text(e.source), text(e.target), oneLine(text(e.kind) || text(e.label), 80)];
    if (from !== to && kind && nodes.has(from) && nodes.has(to)) edges.push({ from, to, kind });
  }
  return { file, nodes, edges };
}

function readNode(id: string, n: Record<string, unknown>): GraphNode {
  const kinds = [n.kind, ...(Array.isArray(n.kinds) ? n.kinds : [])].map((k) => text(k).toLowerCase()).filter((k) => !GENERAL.has(k));
  const kind = KINDS[kinds[0] ?? ""] ?? kinds[0] ?? "";
  const sid = text(n.objectId).toUpperCase();
  const name = oneLine(text(n.label), 200) || oneLine(sid, 200) || `object ${oneLine(id, 40)}`;
  const known = isObject(n.properties) ? oneLine(text(n.properties.domain), 200) : "";
  const domain = known || (kind === "domain" ? name : kind === "computer" ? (/^[^.@]+\.(.+)$/.exec(name)?.[1] ?? "") : (/@([^@]+)$/.exec(name)?.[1] ?? ""));
  return { id, sid, name, kind, domain: domain.toUpperCase(), everybody: isEverybodyId(sid), privileged: n.isTierZero === true || isPrivilegedId(sid), owned: n.isOwnedObject === true };
}

export function judgeGraph({ file, nodes, edges }: Graph, issues: Issues) {
  if (!edges.length) return issues.warn(`${file} has no edges in it. Open a path or a search in BloodHound, and export it with both ends.`);
  const steps = edges.filter((e) => leads(e.kind));
  if (!steps.length) return issues.warn(`${file} has nothing in it that lets one object take over another.`);

  const into = Map.groupBy(steps, (e) => e.to);
  const out = Map.groupBy(steps, (e) => e.from);
  for (const list of into.values()) list.sort((a, b) => preference(a.kind) - preference(b.kind) || compare(a.kind, b.kind));

  const all = [...nodes.values()].sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id));
  const owned = all.filter((n) => n.owned);
  const first = all.filter((n) => out.has(n.id) && !into.has(n.id));
  const privileged = all.filter((n) => n.privileged);
  // The end is Domain Admins or the domain when it is there, then anything privileged.
  const summit = privileged.filter((n) => n.kind === "domain" || isSummitId(n.sid));
  const last = all.filter((n) => into.has(n.id) && !out.has(n.id));
  const goals = privileged.length ? [summit, privileged] : [last];
  if (!privileged.length) issues.warn(`Nothing in ${file} is marked as tier zero, so the paths end where the graph does.`);

  const search = (starts: GraphNode[]) => {
    const left = new Set(starts.map((n) => n.id));
    const found: Hop[][] = [];
    for (const g of goals) {
      const walk = walkBack(g.map((n) => n.id), { into: (id) => into.get(id) ?? [], isStart: (id) => left.has(id), name: (id) => nodes.get(id)!.name, maxSteps: MAX_STEPS });
      for (const exit of walk.exits) found.push(follow(walk, exit));
      for (const exit of walk.exits) left.delete(exit.from);
      if (!left.size) break;
    }
    return found;
  };
  let starts = owned;
  let routes = search(owned);
  if (!routes.length) {
    if (owned.length) issues.warn(`Nothing marked as owned in ${file} leads to a privileged object. The paths start at the objects nothing leads to instead.`);
    starts = first;
    routes = search(first);
  }
  if (!routes.length) issues.warn(`${file} has no way from one end to the other, so no attack path was proposed.`);

  const onRoute = routes.length ? between(starts.map((n) => n.id), routes, into, out) : null;
  report(issues, steps.filter((e) => !onRoute || onRoute(e)), nodes);
  const aside = onRoute ? steps.filter((e) => !onRoute(e) && weaknessOf(edge(e, nodes))).length : 0;
  if (aside) {
    issues.skipped += aside;
    issues.warn(`${were(aside, "right")} left out of the findings, because no path in ${file} uses ${aside === 1 ? "it" : "them"}.`);
  }
  for (const r of distinct(routes).slice(0, MAX_PATHS)) {
    const from = nodes.get(r[0]!.from)!;
    propose(issues, r.map((h) => edge(h, nodes)), from.owned ? "The team controls this account or computer already: it is marked as owned in BloodHound." : "");
  }
}

const edge = ({ from, to, kind }: Hop, nodes: Graph["nodes"]): Edge => ({ kind, from: nodes.get(from)!, to: nodes.get(to)! });

/** Whether an edge is on any way from a start to an end, not only the shortest. */
function between(starts: string[], routes: Hop[][], into: Map<string, Hop[]>, out: Map<string, Hop[]>): (e: Hop) => boolean {
  const spread = (from: Iterable<string>, edges: Map<string, Hop[]>, end: "from" | "to") => {
    const seen = new Set(from);
    for (const id of seen) for (const e of edges.get(id) ?? []) seen.add(e[end]);
    return seen;
  };
  const reached = spread(starts, out, "to");
  const leading = spread(routes.map((r) => r.at(-1)!.to), into, "from");
  return (e) => reached.has(e.from) && leading.has(e.to);
}

/** Leaves out the ways that only differ in who is a member of a group, and detours to one that is there already. */
function distinct(routes: Hop[][]): Hop[][] {
  const chosen: Hop[][] = [];
  const known = new Set<string>();
  for (const r of routes.sort((a, b) => a.length - b.length)) {
    const from = r.findIndex((h) => h.kind !== "MemberOf");
    const key = JSON.stringify(r.slice(Math.max(from, 0)));
    const second = r[1]?.to;
    const detour = chosen.some((c) => c.length < r.length && c[0]!.from === r[0]!.from && c.slice(0, -1).some((h) => h.to === second));
    if (known.has(key) || detour) continue;
    known.add(key);
    chosen.push(r);
  }
  return chosen;
}

const RANK: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

/** The weaknesses behind the edges, one finding for each kind. */
function report(issues: Issues, hops: Hop[], nodes: Graph["nodes"]) {
  const byRule = new Map<string, Map<string, Weakness & { kinds: Set<string>; to: GraphNode; from: GraphNode }>>();
  for (const h of hops) {
    const e = edge(h, nodes);
    const w = weaknessOf(e);
    if (!w) continue;
    const list = byRule.get(w.rule) ?? new Map();
    byRule.set(w.rule, list);
    const key = JSON.stringify([w.domain, w.affected, h.from, h.to]);
    const known = list.get(key);
    if (known) known.kinds.add(h.kind);
    else list.set(key, { ...w, kinds: new Set([h.kind]), from: e.from, to: e.to });
  }
  for (const list of byRule.values()) {
    const items = [...list.values()];
    issues.add({
      rule: items[0]!.rule,
      items,
      domain: (i) => i.domain,
      affected: (i) => i.affected,
      columns: ["From", "What BloodHound calls it", "To", "Privileged"],
      row: (i) => [i.from.name, [...i.kinds].sort((a, b) => preference(a) - preference(b) || compare(a, b)).join(", "), i.to.name, yes(i.to.privileged)],
      severity: (s) => s.reduce<Severity>((worst, i) => (RANK[i.severity] > RANK[worst] ? i.severity : worst), "low"),
      caption: "What the graph from BloodHound shows",
      first: (i) => i.to.privileged,
    });
  }
}
