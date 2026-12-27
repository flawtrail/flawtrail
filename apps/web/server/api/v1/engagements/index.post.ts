// Make an engagement. Whoever looks after the agent leads it, or whoever connected the app.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "engagements");
  const { audit, ...result } = await agentCreateEngagement(me, await readValid(event, agentNewEngagementSchema));
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
