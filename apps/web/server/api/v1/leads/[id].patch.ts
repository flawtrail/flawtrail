// Say what came of a lead, finish it or open it again.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "log");
  const { audit, ...result } = await agentChangeLead(me, param(event), await readValid(event, agentLeadChangeSchema));
  await recordActivity(event, { actor: me, ...audit });
  return result;
});
