// Make an engagement. The owner of the agent leads it, or whoever connected the app or made the key.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "engagements");
  const { audit, ...result } = await agentCreateEngagement(me, await readValid(event, agentNewEngagementSchema));
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
