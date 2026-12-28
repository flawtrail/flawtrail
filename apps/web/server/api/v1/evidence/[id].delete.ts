// Remove evidence that the agent added itself, until the finding is in review.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const { audit, ...result } = await removeOwnEvidence(me, param(event));
  await recordActivity(event, { actor: me, ...audit });
  return result;
});
