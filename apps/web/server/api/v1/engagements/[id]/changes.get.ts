// What others did in the engagement since the agent last looked.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return agentListChanges(me, { engagementId: param(event) }, queryValid(event, agentChangesQuery));
});
