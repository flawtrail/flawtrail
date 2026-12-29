// What is wrong with a theme, or with changes to one. Nothing is saved.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  return agentCheckTheme(me, await readValid(event, agentThemeCheckSchema));
});
