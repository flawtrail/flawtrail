export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await disconnectApp(event, me, param(event), "person");
  return { ok: true };
});
