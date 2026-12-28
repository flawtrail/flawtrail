// What the team still wants to look at, or what came of it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return agentListLeads(me, param(event), queryValid(event, agentLeadQuery).done);
});
