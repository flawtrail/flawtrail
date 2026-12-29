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
  // What has an id was often made before the demo reset, and is gone: to the list it was in.
  const next = safePath(fields.next).replace(/\/c[a-z0-9]{24}(?![a-z0-9]).*$/, "") || "/";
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
  const user = await db.User.where({ email }).select("id").first();
  if (!user) throw sayError(404, "missing.person");
  await endUserSession(event);
  await startUserSession(event, user.id, "demo");
  return { ok: true };
}
