// Report something without knowing its engagement or system. A person puts
// it in the right place.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const body = await readValid(event, agentReportSchema);
  const { audit, ...result } = await reportToInbox(me, body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, result.merged ? 200 : 201);
  return result;
});
