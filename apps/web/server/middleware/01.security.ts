// Baseline headers and a same-origin check for state-changing API calls.
// The session cookie is SameSite=Lax; requiring a same-origin Origin (or
// Sec-Fetch-Site) on POST/PUT/PATCH/DELETE closes the remaining CSRF gaps.
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** What a program in somebody's browser needs to connect to /api/mcp from its own site. No credentials: these routes look at no cookie. */
const FOR_PROGRAMS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
};
const FOR_PROGRAMS_ASKED = {
  "Access-Control-Allow-Methods": "GET, POST",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Last-Event-ID, MCP-Protocol-Version, MCP-Session-Id, MCP-Method, MCP-Name",
  "Access-Control-Max-Age": 86_400,
};

// A second barrier behind the template and document sanitizers: pages load
// nothing from, and send nothing to, another site. Scripts still allow
// 'unsafe-inline' because Nuxt's start-up data is inline.
const csp = (frames: string) => [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${import.meta.dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${import.meta.dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${frames}`,
].join("; ");
const CSP = csp("'self'");
const CSP_UNFRAMED = csp("'none'");

/** Half a year. A browser that has been here over https never tries http again. */
const HTTPS_ONLY = "max-age=15552000";

/** A report by link, for somebody without an account. The router takes /Shared/ for the same page. */
const isShared = (path: string) => /^\/(?:api\/)?shared(?:\/|$)/i.test(path);

export default defineEventHandler((event) => {
  const path = event.path.split("?")[0]!;
  const shared = isShared(path);
  // Nobody presses Allow in a frame that looks like something else, not even one of ours.
  // The router takes /OAuth/… for the same page.
  const unframed = shared || path.toLowerCase().startsWith("/oauth/");
  setResponseHeaders(event, {
    "Content-Security-Policy": unframed ? CSP_UNFRAMED : CSP,
    // Links in a report shouldn't look up their hosts before anyone clicks.
    "X-DNS-Prefetch-Control": "off",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": shared ? "no-referrer" : "strict-origin-when-cross-origin",
    ...(shared && { "X-Robots-Tag": "noindex, nofollow, noarchive" }),
    "X-Frame-Options": unframed ? "DENY" : "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
    ...(useRuntimeConfig(event).public.origin?.startsWith("https://") && { "Strict-Transport-Security": HTTPS_ONLY }),
    // Pages and answers have findings in them: nothing of them stays in the browser of a
    // computer that others use. Files with a cache of their own say so where they are sent.
    ...(!path.startsWith("/_nuxt/") && { "Cache-Control": "private, no-store" }),
  });
  // Registering, tokens and /api/mcp never look at the cookie, so there is
  // nothing to forge, and clients that run in a browser may call them.
  if (isForPrograms(path)) {
    setResponseHeaders(event, FOR_PROGRAMS);
    if (event.method !== "OPTIONS") return;
    setResponseHeaders(event, FOR_PROGRAMS_ASKED);
    return sendNoContent(event);
  }
  if (!path.startsWith("/api/") || !UNSAFE.has(event.method)) return;
  // The same for agents and scripts at /api/v1, once they bring a token:
  // those routes accept nothing else (requireApiToken). Routes that go by the
  // cookie keep the check.
  if (path.startsWith("/api/v1/") && /^Bearer\s+sk_\S+$/i.test(getHeader(event, "authorization") ?? "")) return;
  const site = getHeader(event, "sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw createError({ statusCode: 403, statusMessage: "Cross-site request refused." });
  }
  const origin = getHeader(event, "origin");
  if (origin) {
    const host = getRequestHost(event, { xForwardedHost: proxiesInFront() > 0 });
    const publicOrigin = useRuntimeConfig(event).public.origin;
    let ok = false;
    try {
      const o = new URL(origin);
      ok = o.host === host || (!!publicOrigin && o.origin === new URL(publicOrigin).origin);
    } catch {
      ok = false;
    }
    if (!ok) throw createError({ statusCode: 403, statusMessage: "Cross-site request refused." });
  }
});
