import type { Clock } from "~/utils/format";

// The clock dates are formatted with (see utils/format.ts). The server fixes
// it at render time, in the time zone the browser reported last visit, or on
// a first visit its own (set TZ on the server to choose it). The browser
// hydrates with that same clock, so both render the same markup, then switches
// to its own time zone and ticks every 30 seconds.
function validZone(tz: unknown): string | undefined {
  if (typeof tz !== "string" || !tz || tz.length > 64) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

export default defineNuxtPlugin((nuxtApp) => {
  const zone = useCookie<string | null>("sk-tz", { maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const state = useState<Clock>("sk-clock", () => ({ now: Date.now(), tz: validZone(zone.value) ?? Intl.DateTimeFormat().resolvedOptions().timeZone }));
  if (import.meta.server) return;
  let started = false;
  nuxtApp.hook("app:suspense:resolve", () => {
    if (started) return;
    started = true;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone.value !== tz) zone.value = tz;
    const tick = () => (state.value = { now: Date.now(), tz });
    tick();
    setInterval(tick, 30_000);
  });
});
