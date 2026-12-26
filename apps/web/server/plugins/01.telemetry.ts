import { incoming, startTelemetry, stopTelemetry, telemetryWanted, traceId, watch } from "@flawtrail/telemetry";

// Tells the monitoring of whoever runs this how the requests go, when they asked for it
// (docs/MONITORING.md). A request is named after its route, never its address.

/** Files, and the health check every few seconds. */
const QUIET = /^\/(?:_nuxt|_pdf|__nuxt)\/|^\/[\w-]+\.\w+$|^\/api\/health$/;

export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender || !telemetryWanted()) return;
  const started = startTelemetry({ service: "web", version: useRuntimeConfig().public.version }).then(() =>
    watch(["app.live.people", "app.live.texts"], () => {
      const { people, texts } = collabRooms.open;
      return { "app.live.people": [{ value: people }], "app.live.texts": [{ value: texts }] };
    }),
  );
  started.catch((e) => console.error("[telemetry] could not start", e));

  const handle = nitro.h3App.handler;
  nitro.h3App.handler = (event) => {
    if (QUIET.test(event.path.split("?")[0]!)) return handle(event);
    return incoming(
      event.method,
      // Behind a proxy that takes part. Anybody else could fill the store with traces of their own.
      proxiesInFront() ? event.node.req.headers : null,
      () => handle(event),
      (e) => {
        const route: string = event.context.page ?? event.context.matchedRoute?.path ?? "other";
        const status = e ? ((e as { statusCode?: number }).statusCode ?? 500) : getResponseStatus(event);
        if (status >= 500) console.error(`[request] ${event.method} ${route} failed (${status}). Trace: ${traceId()}`);
        return { route, status };
      },
    );
  };
  nitro.hooks.hook("close", () => stopTelemetry());
});
