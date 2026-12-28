// Remember something that is worth a look and isn't a finding yet.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "log");
  const { audit, ...result } = await agentAddLead(me, param(event), await readValid(event, agentLeadSchema));
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
