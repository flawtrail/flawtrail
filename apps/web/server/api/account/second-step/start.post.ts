import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ password: z.string().max(500).default("") });

// Start setting up a second step for your own password, after confirming it's you.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { password } = await readValid(event, body);
  const user = there(await db.User.where({ id: me.id }).select("passwordHash").first());
  if (!(await confirmsWithPassword(user))) throw sayError(409, "secondStep.noPassword");
  await confirmIdentity(event, me, password);
  return startSecondStep(event, me);
});
