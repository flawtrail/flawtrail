// Submit a finding to the engagement's triage queue (or merge a repeat
// sighting by fingerprint). A human reviews it before it goes anywhere.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const body = await readValid(event, agentFindingSchema);
  const { audit, ...result } = await submitFinding(me, param(event), body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, result.merged ? 200 : 201);
  return result;
});
