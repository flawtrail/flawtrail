// Correct a report of one's own, while it waits in the shared inbox.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const body = await readValid(event, agentReportUpdateSchema);
  const { audit, ...result } = await updateInboxReport(me, param(event), body);
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
