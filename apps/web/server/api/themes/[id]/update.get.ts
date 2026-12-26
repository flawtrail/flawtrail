// The newer version of a theme from the list: what is new, and what stays.
export default defineEventHandler(async (event) => {
  await requireThemes(event);
  return aboutUpdate(await getTheme(param(event)));
});
