import { z } from "zod";

// The shared inbox for people who sort it; for others, what they reported.
const query = z.object({ state: z.enum(["waiting", "accepted", "dismissed"]).default("waiting"), mine: z.enum(["1"]).optional() });
const PAGE = 200;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const where = { AND: [inboxScope(user), q.mine ? { reporterId: user.id } : {}] };
  const [rows, states] = await Promise.all([
    prisma.inboxItem.findMany({ where: { AND: [where, { state: q.state }] }, select: inboxListSelect, orderBy: q.state === "waiting" ? { createdAt: "desc" } : { decidedAt: "desc" }, take: PAGE }),
    prisma.inboxItem.groupBy({ by: ["state"], where, _count: true }),
  ]);
  const count = (state: string) => states.find((s) => s.state === state)?._count ?? 0;
  const outcomes = await inboxOutcomes(user, rows.map((r) => r.findingId));
  return {
    items: rows.map((r) => inboxListItem(r, outcomes)),
    counts: { waiting: count("waiting"), accepted: count("accepted"), dismissed: count("dismissed") },
    canSort: maySortInbox(user),
    canReport: mayReport(user),
  };
});
