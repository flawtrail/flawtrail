import { demoOn } from "@flawtrail/db";

// With DEMO=true everybody walks in (docs/OPERATIONS.md, "A public demo"). They read what the example people
// may read, and change what is in the list of utils/demo.ts, in small pieces.

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_BYTES = 256 * 1024;
const MINUTE = 60_000;

const WAIT = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="10"><title>One moment</title>
<style>:root{color-scheme:light dark}body{display:grid;min-height:90vh;place-content:center;text-align:center;font:1.05rem/1.6 system-ui,sans-serif}h1{margin:0;font-size:1.6rem}</style>
<h1>The demo is starting over</h1><p>This page tries again by itself.</p>`;

export default defineEventHandler(async (event) => {
  if (!demoOn()) return;
  const path = event.path.split("?")[0]!;
  // Whether the server works, and what every page needs, has nothing to do with it.
  if (path === "/api/health" || path.startsWith("/_nuxt/") || path === "/favicon.svg") return;
  setResponseHeader(event, "X-Robots-Tag", "noindex, nofollow");

  const state = await demoIs();
  if (state === "none") throw createError({ statusCode: 503, statusMessage: "DEMO is set, but this installation isn't a demo. See docs/OPERATIONS.md." });
  if (state === "filling") {
    setResponseHeader(event, "Retry-After", 10);
    if (!READS.has(event.method) || path.startsWith("/api/")) throw createError({ statusCode: 503, statusMessage: "The demo is being reset. Try again in half a minute." });
    setResponseStatus(event, 503);
    setResponseHeader(event, "Content-Type", "text/html; charset=utf-8");
    return WAIT;
  }
  if (READS.has(event.method)) return;

  if (/^multipart\//i.test(getHeader(event, "content-type") ?? "")) throw createError({ statusCode: 403, statusMessage: "Files can't be uploaded in the demo." });
  const route = demoRoute(event.method, path);
  if (!route) throw createError({ statusCode: 403, statusMessage: "This is turned off in the demo. It works in your own installation." });
  // Browsers say how much they send.
  if (getHeader(event, "transfer-encoding") || Number(getHeader(event, "content-length") ?? 0) > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: "That is too large for the demo." });
  await throttle(event, "demo", { limit: 120, windowMs: MINUTE, lockMs: MINUTE });
  if (!route.heavy) return;
  await throttle(event, "demo-file", { limit: 6, windowMs: 10 * MINUTE, lockMs: 5 * MINUTE });
  await throttleKey("demo-file", { limit: 200, windowMs: 60 * MINUTE, lockMs: 5 * MINUTE });
});
