// What others did to a finding since the agent last looked.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return agentListChanges(me, { findingId: param(event) }, queryValid(event, agentChangesQuery));
});
