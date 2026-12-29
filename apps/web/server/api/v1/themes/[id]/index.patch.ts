// Changes a theme's draft: some of its files and values, or all of it. What reports use
// changes when a person publishes (utils/agent-themes.ts).
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { audit, ...result } = await agentWriteTheme(me, param(event), await readValid(event, agentThemeSchema));
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
