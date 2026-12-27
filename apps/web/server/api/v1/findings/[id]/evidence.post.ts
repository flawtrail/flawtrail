// Attach evidence (and more affected assets) to a finding. In one that was
// checked already it is internal; released findings can't be changed.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const body = await readValid(event, agentEvidenceBatchSchema);
  const { audit, ...result } = await addEvidence(me, param(event), body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
