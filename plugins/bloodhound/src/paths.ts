import { type Edge, type Node, tell, weaknessOf } from "./edges.ts";
import type { Issues } from "./issues.ts";
import { oneLine } from "./text.ts";

// An attack path as a story: one step for each edge, in words, with the
// finding that makes it possible.

/** In the first step, so whoever puts the path in a report reads it and replaces it with what the team did. */
const UNTRIED = "Going by BloodHound's data, each step was possible when it was collected.";

/** SVC-SQL instead of SVC-SQL@NORDLYS.EXAMPLE, for a path that stays in one domain. */
const short = ({ name, kind, domain }: Node) => (kind === "domain" || !domain ? name : name.toUpperCase().endsWith(domain) && name.length > domain.length + 1 ? name.slice(0, -domain.length - 1) : name);

/** Proposes the path. `before` is said first, about where it starts. */
export function propose(issues: Issues, edges: Edge[], before = "") {
  const nodes = [edges[0]!.from, ...edges.map((e) => e.to)];
  const together = new Set(nodes.map((n) => n.domain).filter(Boolean)).size < 2;
  const name = (n: Node) => oneLine(together ? short(n) : n.name, 120);
  const start = nodes[0]!;
  const goal = nodes.at(-1)!;
  // The first thing that is taken over tells two paths between the same ends apart.
  const over = edges.find((e) => e.kind !== "MemberOf" && e.to !== goal)?.to;
  const end = goal.kind === "domain" ? `control of ${name(goal)}` : name(goal);
  const domain = goal.domain || "the domain";
  const everything = goal.kind === "domain" || goal.kind === "group";

  issues.propose({
    title: oneLine(`From ${name(start)} to ${end}${over ? ` through ${name(over)}` : ""}`, 200),
    severity: goal.privileged ? "critical" : "medium",
    outcome: oneLine(
      `${!goal.privileged ? `Control of ${name(goal)}.` : everything ? `Full control of ${domain}: every account, every computer and all data in it.` : `Control of ${name(goal)}, and through it of ${domain}.`}`,
      500,
    ),
    steps: edges.map((edge, i) => {
      const { title, text } = tell(edge.kind, name(edge.from), name(edge.to), edge.to.kind);
      const w = weaknessOf(edge);
      return {
        title: oneLine(title),
        text: oneLine(i ? text : `${before} ${text} ${UNTRIED}`, 2000),
        ...(w && issues.has(w.rule, w.domain) && { issue: { rule: w.rule, group: w.domain || undefined } }),
      };
    }),
  });
}
