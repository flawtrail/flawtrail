/** A plugin's own icon, from its folder. Finished when the website is built, like every page. */
export default defineEventHandler(async (event) => {
  const icon = await useStorage("assets:plugins").getItem(`${getRouterParam(event, "id")}/icon.svg`);
  if (!icon) throw createError({ statusCode: 404 });
  setResponseHeader(event, "content-type", "image/svg+xml");
  return String(icon);
});
