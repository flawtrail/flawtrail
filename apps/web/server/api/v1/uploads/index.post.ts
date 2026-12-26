// How to send a picture or PDF, to attach as evidence.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  assertMaySubmit(me);
  return uploadPass(me);
});
