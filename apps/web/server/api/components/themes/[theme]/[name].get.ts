// One component of a theme with its template, to make one of the organisation's from it.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  return themeComponentAsOwn(user, param(event, "theme"), param(event, "name"));
});
