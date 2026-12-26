export default defineEventHandler(async (event) => {
  await requireThemes(event);
  return shareForm(await getTheme(param(event)));
});
