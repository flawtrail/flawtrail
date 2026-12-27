// The newer version of a theme that isn't from here: what is new, and what stays.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  return aboutUpdate(await getTheme(param(event)));
});
