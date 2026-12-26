export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  return updateStatus();
});
