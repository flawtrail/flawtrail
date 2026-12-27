// One request, for whoever asked, for the one who answers the technical
// questions once it is planned, and for whoever plans tests.
export default defineEventHandler(async (event) => {
  const { user, ask, sides } = await requireAsk(event, param(event));
  return askDetail(user, ask, sides);
});
