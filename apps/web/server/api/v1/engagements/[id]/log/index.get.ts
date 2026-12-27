// The activity log: who did what, from where, against what and when.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return agentReadLog(me, param(event), queryValid(event, agentLogQuery));
});
