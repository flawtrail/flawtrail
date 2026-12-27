import type { H3Event } from "h3";
import { z } from "zod";
import { DEMO_PEOPLE, safePath, type DemoPerson } from "@flawtrail/core";
import { demoOn } from "@flawtrail/db";

const body = z.object({ as: z.enum(DEMO_PEOPLE.map((p) => p.as) as [DemoPerson, ...DemoPerson[]]) });

// Comes into a demo as one of its people. Everywhere else there is no such page
// (middleware/03.demo.ts has looked whether this really is a demo).
export default defineEventHandler(async (event) => {
  if (!demoOn()) throw sayError(404, "missing.page");
  const fields = await plainForm(event);
  if (!fields) return enter(event, (await readValid(event, body)).as);
  const next = safePath(fields.next);
  try {
    await enter(event, body.parse(fields).as);
    return sendRedirect(event, next, 303);
  } catch (e) {
    return backTo(event, "/login", e, { next });
  }
});

async function enter(event: H3Event, as: DemoPerson) {
  await throttle(event, "demo-enter", { limit: 40, windowMs: 10 * 60_000, lockMs: 5 * 60_000 });
  const { email } = DEMO_PEOPLE.find((p) => p.as === as)!;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) throw sayError(404, "missing.person");
  await endUserSession(event);
  await startUserSession(event, user.id, "demo");
  return { ok: true };
}
