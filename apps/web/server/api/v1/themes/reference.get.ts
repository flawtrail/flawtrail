// How the files of a theme are written, one topic or one built-in component at a time.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  return agentThemeReference(me, queryValid(event, agentThemeReferenceQuery));
});
