import { refreshSources } from "../../utils/plugins/catalog";

// Look for new versions now: on the list, and in the repositories.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "plugins.manage");
  await throttle(event, `plugin-refresh:${user.id}`, { limit: 10, windowMs: 60_000, lockMs: 60_000 });
  await refreshSources();
  return { ok: true };
});
