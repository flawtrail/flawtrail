// Whoever asked doesn't need the test any more.
export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  if (!sides.mine) deny("Only the person who sent the request can withdraw it.");
  await changeAsk(ask.id, () => ({ state: "withdrawn", decidedById: user.id, decidedAt: new Date() }));
  await recordActivity(event, { actor: user, action: "withdrew_test_request", ...(await askAudit(ask)) });
  return { ok: true };
});
