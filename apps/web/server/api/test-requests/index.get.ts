import { OPEN_ASKS, OPEN_ENGAGEMENTS } from "@flawtrail/core";
import { and, count, not, or, type Where } from "@flawtrail/db";
import { z } from "zod";

// Tests people ask for: those that wait for the security team, for whoever
// plans them, or one's own. With `decided`, what became of the others.
const query = z.object({ side: z.enum(["team", "mine"]), decided: z.enum(["1"]).optional() });
const SHOWN = 200;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const waits: Where<"TestRequest"> = (t) => t.state.in(OPEN_ASKS);
  // Whoever asked still follows one that is planned, until the report is there.
  const open: Where<"TestRequest"> = q.side === "mine" ? (t) => or(waits(t), t.state.eq("draft"), and(t.state.eq("planned"), t.engagement.some((e) => e.status.in(OPEN_ENGAGEMENTS)))) : waits;
  const side = q.side === "team" ? asksToDecide(user) : asksFollowed(user);
  const where: Where<"TestRequest"> = (t) => and(side(t), q.decided ? not(open(t)) : open(t));
  const [rows, total] = await Promise.all([
    db.TestRequest.with(askSelect)
      .where(where)
      .orderBy(q.decided ? [(t) => t.updatedAt.desc()] : [(t) => t.sentAt.desc({ nulls: "first" }), (t) => t.createdAt.desc()])
      .limit(SHOWN)
      .all(),
    count(db.TestRequest.where(where)),
  ]);
  return { items: await askList(user, rows), total };
});
