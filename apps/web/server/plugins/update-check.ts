import { demoOn } from "@flawtrail/db";
import { lookForUpdate } from "../utils/updates";

// Looks for a new version, so administrators see on Home and hear by email that
// one fixes a vulnerability. An answer is kept for twelve hours and a failure for one
// (utils/updates.ts), so most of these looks ask nobody.
const LOOK_EVERY_MS = 60 * 60_000;

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender || import.meta.dev || demoOn()) return;
  const look = () => void lookForUpdate().catch((e) => console.error("[updates] could not look for a new version", e));
  const first = setTimeout(look, 10_000);
  const timer = setInterval(look, LOOK_EVERY_MS);
  nitro.hooks.hook("close", () => {
    clearTimeout(first);
    clearInterval(timer);
  });
});
