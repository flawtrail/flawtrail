// The draft as one file with its pictures and fonts in it, as people export it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  const { audit, file } = await agentThemeFile(me, param(event));
  await recordActivity(event, { actor: me, ...audit });
  return file;
});
