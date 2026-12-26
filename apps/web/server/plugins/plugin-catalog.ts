import { refreshSources } from "../utils/plugins/catalog";

// Keeps an eye on where plugins come from, so new versions show up and a
// harmful one stops by itself.
const EVERY_MS = 6 * 60 * 60_000;

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return;
  const refresh = () => void refreshSources().catch((e) => console.error("[plugins] Could not look for new versions.", e));
  const first = setTimeout(refresh, 15_000);
  const timer = setInterval(refresh, EVERY_MS);
  nitro.hooks.hook("close", () => {
    clearTimeout(first);
    clearInterval(timer);
  });
});
