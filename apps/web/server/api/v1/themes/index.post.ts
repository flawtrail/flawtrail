// A new theme, as a draft. Nobody can choose it for a report until a person publishes it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { audit, ...result } = await agentCreateTheme(me, await readValid(event, agentNewThemeSchema));
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
