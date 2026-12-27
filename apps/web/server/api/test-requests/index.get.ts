import { OPEN_ASKS, OPEN_ENGAGEMENTS } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

// Tests people ask for: those that wait for the security team, for whoever
// plans them, or one's own. With `decided`, what became of the others.
const query = z.object({ side: z.enum(["team", "mine"]), decided: z.enum(["1"]).optional() });
const SHOWN = 200;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const waits: Prisma.TestRequestWhereInput = { state: { in: OPEN_ASKS } };
  // Whoever asked still follows one that is planned, until the report is there.
  const open = q.side === "mine" ? { OR: [waits, { state: "draft" }, { state: "planned", engagement: { is: { status: { in: OPEN_ENGAGEMENTS } } } }] } : waits;
  const where: Prisma.TestRequestWhereInput = { AND: [q.side === "team" ? asksToDecide(user) : asksFollowed(user), q.decided ? { NOT: open } : open] };
  const [rows, total] = await Promise.all([
    prisma.testRequest.findMany({ where, orderBy: q.decided ? { updatedAt: "desc" } : [{ sentAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }], take: SHOWN, select: askSelect }),
    prisma.testRequest.count({ where }),
  ]);
  return { items: await askList(user, rows), total };
});
