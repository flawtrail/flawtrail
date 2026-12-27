// What the form and the filters of the activity log offer.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  return logKnown(id, a.user);
});
