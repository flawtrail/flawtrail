import { z } from "zod";

// No test this time. Whoever asked reads the reason.
const body = z.object({ reason: z.string().trim().min(1, "Enter a reason. The person who requested the test can read it.").max(2000) });

export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  if (!sides.team) deny("Only people who plan tests can decline a request.");
  const { reason } = await readValid(event, body);
  await changeAsk(ask.id, () => ({ state: "declined", reason, decidedById: user.id, decidedAt: new Date() }));
  await recordActivity(event, { actor: user, action: "declined_test_request", ...(await askAudit(ask)) });
  return { ok: true };
});
