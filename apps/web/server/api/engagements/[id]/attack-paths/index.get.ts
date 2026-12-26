export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  return attackPathsOf(id);
});
