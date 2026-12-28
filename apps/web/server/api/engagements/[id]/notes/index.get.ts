import { findingRef } from "@flawtrail/core";
import { z } from "zod";
import { and, everything } from "@flawtrail/db";

// The engagement journal: what testers and agents did, in order. `state`: of leads.
const query = z.object({ kind: z.enum(["note", "agent_log", "import", "lead"]).optional(), state: z.enum(["open", "done"]).optional(), finding: z.string().max(64).optional(), before: z.string().max(40).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  const asked = queryValid(event, query);
  const { state, finding, before } = asked;
  // Only leads have a state.
  const kind = state ? "lead" : asked.kind;
  const rows = await db.EngagementNote.where({ engagementId: id })
    .where((n) =>
      and(
        kind ? n.kind.eq(kind) : everything(),
        state ? (state === "open" ? n.doneAt.isNull() : n.doneAt.isNotNull()) : everything(),
        finding ? n.findingId.eq(finding) : everything(),
        before ? n.createdAt.lt(new Date(before)) : everything(),
      ),
    )
    .orderBy((e) => e.createdAt.desc())
    .limit(100)
    .include("author", (u) => u.select("id", "name", "kind"))
    .include("finding", (f) => f.select("id", "number", "title"))
    .include("import", (i) => i.select("stats"))
    .all();
  return {
    items: rows.map((n) => ({
      id: n.id,
      kind: n.kind,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      doneAt: n.doneAt?.toISOString() ?? null,
      outcome: n.outcome,
      /** An import that added and changed nothing. */
      empty: !!n.import && broughtNothing(n.import.stats),
      author: n.author,
      finding: n.finding ? { id: n.finding.id, ref: n.finding.number ? findingRef(n.finding.number) : null, title: n.finding.title } : null,
    })),
    more: rows.length === 100,
  };
});
