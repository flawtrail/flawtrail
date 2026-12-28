// Correct evidence that the agent added itself, until the finding is in review.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const { audit, ...result } = await updateEvidence(me, param(event), await readValid(event, agentEvidencePatchSchema));
  await recordActivity(event, { actor: me, ...audit });
  return result;
});
