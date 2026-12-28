import { allOf, everything } from "@flawtrail/db";
import { z } from "zod";

// The shared inbox for people who sort it; for others, what they reported.
const query = z.object({ state: z.enum(["waiting", "accepted", "dismissed"]).default("waiting"), mine: z.enum(["1"]).optional() });
const PAGE = 200;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const where = allOf(inboxScope(user), q.mine ? (i) => i.reporterId.eq(user.id) : everything);
  const [rows, states] = await Promise.all([
    db.InboxItem.with(inboxListSelect).where(where).where({ state: q.state }).orderBy((i) => (q.state === "waiting" ? i.createdAt.desc() : i.decidedAt.desc())).limit(PAGE).all(),
    db.InboxItem.where(where).groupBy("state").aggregate((all) => ({ n: all.count() })),
  ]);
  const count = (state: string) => states.find((s) => s.state === state)?.n ?? 0;
  const outcomes = await inboxOutcomes(user, rows.map((r) => r.findingId));
  return {
    items: rows.map((r) => inboxListItem(r, outcomes)),
    counts: { waiting: count("waiting"), accepted: count("accepted"), dismissed: count("dismissed") },
    canSort: maySortInbox(user),
    canReport: mayReport(user),
  };
});
