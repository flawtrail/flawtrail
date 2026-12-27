// Write in the activity log.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  const { audit, ...result } = await agentLogActivity(me, param(event), await readValid(event, agentLogSchema));
  if (audit) await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
