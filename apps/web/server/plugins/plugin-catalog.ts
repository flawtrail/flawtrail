import { refreshSources } from "../utils/plugins/catalog";

// Keeps an eye on where plugins come from, so new versions show up and a
// harmful one stops by itself.
const EVERY_MS = 6 * 60 * 60_000;
/** After a try that didn't work: a server that was away, or a list that was being published just then. */
const AGAIN_MS = 30 * 60_000;

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return;
  let closed = false;
  const look = async () => {
    const read = await refreshSources().catch((e) => {
      console.error("[plugins] Could not look for new versions.", e);
      return false;
    });
    if (!closed) timer = setTimeout(look, read ? EVERY_MS : AGAIN_MS);
  };
  let timer = setTimeout(look, 15_000);
  nitro.hooks.hook("close", () => {
    closed = true;
    clearTimeout(timer);
  });
});
