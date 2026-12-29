// A theme's draft as files: texts as text, pictures and fonts by name, size and hash.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { files } = queryValid(event, agentThemeQuery);
  return agentReadTheme(me, param(event), files?.split(",").map((f) => f.trim()).filter(Boolean));
});
