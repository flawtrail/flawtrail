export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  await disconnectApp(event, me, param(event), "admin");
  return { ok: true };
});
