// The organisation's report themes, for a key that may make and edit them.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "themes");
  return listThemesFor(me);
});
