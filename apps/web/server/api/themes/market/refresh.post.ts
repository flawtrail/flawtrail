import { refreshCatalog } from "../../../utils/plugins/catalog";

// Look at the list again now. It is read every six hours by itself.
export default defineEventHandler(async (event) => {
  const user = await requireThemes(event);
  await throttle(event, `theme-refresh:${user.id}`, { limit: 10, windowMs: 60_000, lockMs: 60_000 });
  await refreshCatalog();
  return { ok: true };
});
