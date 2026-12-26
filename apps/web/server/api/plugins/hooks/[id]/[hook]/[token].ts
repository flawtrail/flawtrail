import { createHash, timingSafeEqual } from "node:crypto";
import { activePlugin } from "../../../../../utils/plugins/active";
import { PluginError, runPlugin } from "../../../../../utils/plugins/run";

// Where other systems call a plugin (a ticket was closed, a calendar asks for
// its dates). There is no session: the address holds a token, and the plugin
// checks a signature when the sender has one. It runs with the plugin's
// permissions only. What it changes is recorded in utils/plugins/calls.ts.
const sameSecret = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const MAX_BODY = 1024 * 1024;
const PRIVATE = new Set(["cookie", "host", "connection", "content-length", "x-flawtrail-dev-peer"]);

export default defineEventHandler(async (event) => {
  await throttle(event, "plugin-hook", { limit: 300, windowMs: 60_000, lockMs: 60_000 });
  const [id, hook, token] = [param(event), param(event, "hook"), param(event, "token")];
  const plugin = await activePlugin(id);
  const known = plugin && (await prisma.plugin.findUnique({ where: { id }, select: { hookToken: true } }));
  const right = !!known && sameSecret(token, known.hookToken);
  const declared = plugin?.package.manifest.hooks.find((h) => h.id === hook);
  if (!plugin || !right || !declared) notFound("That address");
  const method = event.method === "HEAD" ? "GET" : event.method;
  if (!(declared.methods as string[]).includes(method)) throw createError({ statusCode: 405, statusMessage: `Use ${declared.methods.join(" or ")}.` });
  await throttleKey(`plugin-hook:${id}`, { limit: 600, windowMs: 60_000, lockMs: 60_000 });
  if (Number(getHeader(event, "content-length") ?? 0) > MAX_BODY) throw createError({ statusCode: 413, statusMessage: "Send at most 1 MB." });
  const body = method === "POST" ? ((await readRawBody(event, "utf8")) ?? "") : "";
  if (Buffer.byteLength(body) > MAX_BODY) throw createError({ statusCode: 413, statusMessage: "Send at most 1 MB." });

  const headers = Object.fromEntries(Object.entries(getRequestHeaders(event)).flatMap(([k, v]) => (v === undefined || PRIVATE.has(k) ? [] : [[k, String(v)]])));
  const query = Object.fromEntries(Object.entries(getQuery(event)).map(([k, v]) => [k, String(Array.isArray(v) ? v[0] : (v ?? ""))]));
  try {
    const r = await runPlugin(plugin, { kind: "hook", name: hook, input: { method, query, headers, body }, person: null, event });
    // Whatever the plugin answers, a browser must not run it as a page of Flawtrail.
    setResponseHeaders(event, { "content-type": `${r.type}; charset=utf-8`, "content-security-policy": "default-src 'none'; sandbox", "cache-control": "no-store" });
    setResponseStatus(event, r.status);
    return r.body;
  } catch (e) {
    // The sender learns that it failed; administrators find out why in Settings.
    if (e instanceof PluginError) throw createError({ statusCode: 502, statusMessage: "The plugin couldn't handle this." });
    throw e;
  }
});
