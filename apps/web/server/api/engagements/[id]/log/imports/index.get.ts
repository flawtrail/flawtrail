// The files that were imported into the activity log.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  return { items: await logImports(id, a) };
});
