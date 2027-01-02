import type { GraphKind, GraphEdge, GraphNode, AssetGraphData } from "../../../server/utils/inventory/graph";

export const graphIcons: Record<GraphKind, string> = {
  ip: "server", host: "server", network: "network", application: "box", device: "server-cog",
  domain: "globe", service: "plug", certificate: "shield-check", api: "braces", route: "route", finding: "triangle-alert", owner: "users",
};
type Point = { x: number; y: number };
type Card = Point & GraphNode;
type Line = { edge: GraphEdge; path: string; a: Point; b: Point; label?: Point };
const order: GraphKind[] = ["network", "domain", "ip", "host", "device", "application", "service", "certificate", "api", "route", "finding", "owner"];

// A bounded neighbourhood needs no physics simulation. Keep shared nodes in one place,
// with a single layout parent, and draw the remaining connections after positioning.
export function arrangeGraph(data: Pick<AssetGraphData, "nodes" | "edges" | "root">, mobile: boolean) {
  const w = mobile ? 164 : 202, h = mobile ? 64 : 62;
  const root = data.root;
  const nodes = new Map(data.nodes.map(n => [n.id, n]));
  const adjacent = new Map(data.nodes.map(n => [n.id, new Set<string>()]));
  for (const e of data.edges) {
    adjacent.get(e.from)?.add(e.to);
    adjacent.get(e.to)?.add(e.from);
  }
  const byKind = (a: string, b: string) => {
    const one = nodes.get(a)!, two = nodes.get(b)!;
    return order.indexOf(one.kind) - order.indexOf(two.kind) || one.label.localeCompare(two.label) || a.localeCompare(b);
  };
  const direct = Array.from(adjacent.get(root)!).sort(byKind);
  const parent = new Map(direct.map(id => [id, root]));
  const kids = new Map<string, string[]>();
  for (const id of direct) {
    const children = [...adjacent.get(id)!].filter(c => c !== root && !parent.has(c)).sort(byKind);
    for (const c of children) parent.set(c, id);
    kids.set(id, children);
  }
  const placed = new Map<string, Card>();
  function put(id: string, x: number, y: number) {
    placed.set(id, { ...nodes.get(id)!, x, y });
  }
  put(root, 0, 0);
  if (mobile) {
    // Two columns, readable at phone width. Keep each service with its routes.
    const row = [0, 0];
    // Place large branches first. A service's children share their own short
    // trunk, separate from the central spine of the asset.
    const branches = [...direct].sort((a, b) => kids.get(b)!.length - kids.get(a)!.length);
    for (const id of branches) {
      const side = row[0]! <= row[1]! ? 0 : 1;
      const x = side ? -102 : 102;
      for (const item of [id, ...kids.get(id)!]) {
        put(item, x, 96 + row[side]! * 85);
        row[side] = row[side]! + 1;
      }
    }
  } else {
    const left: string[] = [], right: string[] = [];
    let top = 0, bottom = 0;
    for (const id of direct) {
      const kind = nodes.get(id)!.kind;
      if (kind === "network" && !kids.get(id)!.length && !top) put(id, 0, -196 * ++top);
      else if (kind === "owner") put(id, 0, 186 * ++bottom);
      else if (["service", "api", "certificate", "finding"].includes(kind)) right.push(id);
      else left.push(id);
    }
    function column(ids: string[], side: number) {
      const units = (id: string) => Math.max(1, kids.get(id)!.length);
      const height = ids.reduce((n, id) => n + units(id), 0);
      const gap = Math.max(98, Math.min(194, 490 / height));
      let y = -(height - 1) * gap / 2;
      for (const id of ids) {
        put(id, side * 298, y + (units(id) - 1) * gap / 2);
        kids.get(id)!.forEach((kid, i) => put(kid, side * 596, y + i * gap));
        y += units(id) * gap;
      }
    }
    column(left, -1);
    column(right, 1);
  }
  const lines: Line[] = [];
  for (const edge of data.edges) {
    const from = placed.get(edge.from)!, to = placed.get(edge.to)!;
    const dx = Math.sign(to.x - from.x), dy = Math.sign(to.y - from.y);
    const x = (from.x + to.x) / 2, y = (from.y + to.y) / 2;
    if (mobile && (edge.from === root || edge.to === root)) {
      const end = edge.from === root ? to : from;
      const a = { x: 0, y: h / 2 }, b = { x: end.x - Math.sign(end.x) * w / 2, y: end.y };
      lines.push({ edge, a, b, path: 'M0,' + a.y + ' V' + (b.y - 12) + ' Q0,' + b.y + ' ' + b.x + ',' + b.y });
    } else if (mobile && !dx) {
      const start = from.y < to.y ? from : to, end = start === from ? to : from;
      const sign = Math.sign(x), rail = sign * 10;
      const a = { x: x - sign * w / 2, y: start.y + 14 };
      const b = { x: a.x, y: end.y };
      lines.push({ edge, a, b, path: 'M' + a.x + ',' + a.y + ' Q' + rail + ',' + a.y + ' ' + rail + ',' + (a.y + 10)
        + ' V' + (b.y - 10) + ' Q' + rail + ',' + b.y + ' ' + b.x + ',' + b.y });
    } else if (!dx) {
      const a = { x, y: from.y + dy * h / 2 }, b = { x, y: to.y - dy * h / 2 };
      lines.push({ edge, a, b, path: 'M' + x + ',' + a.y + ' V' + b.y, label: !mobile && Math.abs(a.y - b.y) > 40 ? { x, y } : undefined });
    } else {
      const a = { x: from.x + dx * w / 2, y: from.y }, b = { x: to.x - dx * w / 2, y: to.y };
      lines.push({ edge, a, b, path: 'M' + a.x + ',' + a.y + ' C' + x + ',' + a.y + ' ' + x + ',' + b.y + ' ' + b.x + ',' + b.y, label: mobile ? undefined : { x, y } });
    }
  }
  const cards = [...placed.values()];
  const xs = cards.map(c => c.x), ys = cards.map(c => c.y);
  return { cards, lines, parent, w, h, cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2,
    width: Math.max(...xs) - Math.min(...xs) + w, height: Math.max(...ys) - Math.min(...ys) + h };
}
