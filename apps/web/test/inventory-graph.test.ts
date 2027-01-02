import { describe, expect, it } from "vitest";
import { arrangeGraph } from "../app/components/inventory/graph-layout";
import { graphQuery } from "../server/utils/inventory/graph-input";
import type { GraphNode, GraphEdge } from "../server/utils/inventory/graph";

describe("inventory graph", () => {
  it("keeps expansion and paging bounded", () => {
    expect(graphQuery.parse({})).toMatchObject({ page: 1, view: "all", hops: 2 });
    for (const input of [{ hops: 0 }, { hops: 3 }, { page: -1 }, { page: 0.5 }, { page: 100001 }, { view: "all-customers" }, { at: "2026-02-30" }]) {
      expect(graphQuery.safeParse(input).success).toBe(false);
    }
  });
  for (const mobile of [false, true]) {
    it("places shared nodes once without collisions on " + (mobile ? "mobile" : "desktop"), () => {
      const root = "a";
      const nodes: GraphNode[] = [{ id: root, kind: "ip", label: "10.0.1.5" }];
      const edges: GraphEdge[] = [];
      function node(id: string, kind: GraphNode["kind"], parent = root) {
        nodes.push({ id, label: id, kind });
        edges.push({ from: parent, to: id, kind: "uses" });
      }
      node("subnet", "network");
      node("ops", "owner");
      node("dev", "owner");
      node("https", "service");
      node("cert", "certificate", "https");
      node("api", "api", "https");
      node("admin", "service");
      edges.push({ from: "admin", to: "cert", kind: "presents" });
      for (let i = 0; i < 10; i++) {
        node("site" + i, "domain");
        node("host" + i, "host", "site" + i);
      }
      const data = { root, nodes, edges };
      const { cards, w, h, lines } = arrangeGraph(data, mobile);
      expect(cards).toHaveLength(nodes.length);
      expect(lines).toHaveLength(edges.length);
      expect(arrangeGraph({ root, nodes: [...nodes].reverse(), edges: [...edges].reverse() }, mobile).cards).toEqual(cards);
      for (const a of cards) {
        expect(cards.some(b => a !== b && Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < h)).toBe(false);
      }
    });
  }
});
