// Attach evidence (and more affected assets) to a finding this agent
// submitted, or one still in triage. Released findings can't be changed.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  const body = await readValid(event, agentEvidenceBatchSchema);
  const { audit, ...result } = await addEvidence(me, param(event), body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
