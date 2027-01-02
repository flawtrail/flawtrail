import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_CAN, demoRoute } from "../server/utils/demo";
import { DEMO_PLUGINS } from "../server/utils/plugins/demo";
import { resetThrottle, throttleKey } from "./limits";

// What visitors of a public demo can do. Every route that changes something is on one
// side or the other: a new one fails here until somebody decided.

const API = join(import.meta.dirname, "../server/api");
const routes = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".get.ts"))
  .map((f) => f.replaceAll("\\", "/").replace(/\.ts$/, ""));

/** Accounts, settings, what runs code, what takes files or reaches other places, and what can't be made again. */
const CANT = [
  /^(account|agents|ai|away|components|customers|fields|groups|home|oauth|roles|settings|synonyms|themes|users|v1|vendors|webhooks)\//,
  /^plugins\/(?!\[id\]\/(run|views\/\[view\]\/file)\.post$)/,
  /^(checklist-templates|finding-templates|snippets|systems)\//,
  /^mcp\.post$/,
  /^auth\/(login|new-password|passkey|second-step)/,
  /^assets\//,
  /^uploads\//,
  /^shared\//,
  /^engagements\/\[id\]\/(links|lock|pdf-password)\//,
  /^engagements\/\[id\]\/keep\.post$/,
  /^evidence\/\[id\]\/picture\.post$/,
  /^engagements\/\[id\]\/(findings\/(draft|import)|imports\/index)\.post$/,
  /^engagements\/\[id\]\/log\/imports\//,
  /^inventory\/(bulk|images|import|settings|sources)\//,
  /^inventory\/assets\/\[id\]\/(images\.post|schemas\.post|index\.delete)$/,
  /^(engagements|findings)\/\[id\]\/index\.delete$/,
  /^checklists\/\[id\]\.delete$/,
];

/** What a browser asks for to reach the route in this file. */
function request(file: string) {
  const [, path, method = "post"] = /^(.+?)(?:\/index)?(?:\.(\w+))?$/.exec(file)!;
  return [method.toUpperCase(), `/api/${path!.replace(/\[\w+\]/g, "cm1x")}`] as const;
}

describe("what a demo does", () => {
  it.each(routes)("%s is decided", (file) => {
    const can = (DEMO_CAN as readonly string[]).includes(file);
    expect(can, `${file} is in both lists or in none`).toBe(!CANT.some((r) => r.test(file)));
    expect(!!demoRoute(...request(file))).toBe(can);
  });

  it("names only routes that are there", () => {
    expect(DEMO_CAN.filter((f) => !routes.includes(f))).toEqual([]);
  });

  it.each(DEMO_PLUGINS)("the plugin %s comes with Flawtrail and reaches nothing outside", (id) => {
    const manifest = JSON.parse(readFileSync(join(import.meta.dirname, `../../../plugins/${id}/plugin.json`), "utf8")) as { id: string; permissions?: string[]; hosts?: unknown; settings?: { type: string }[]; views?: { place: string }[] };
    expect(manifest).toMatchObject({ id, publisher: "Flawtrail" });
    expect(manifest.hosts).toBeUndefined();
    // Nothing that visitors could set up for each other: the demo lets them use screens.
    expect((manifest.views ?? []).filter((v) => v.place === "settings")).toEqual([]);
    // No secret of ours, and nothing it can change.
    expect((manifest.settings ?? []).filter((s) => s.type === "secret")).toEqual([]);
    expect((manifest.permissions ?? []).filter((p) => !p.startsWith("read:"))).toEqual([]);
  });

  it.each([
    ["POST", "/api/themes"],
    ["POST", "/API/findings/cm1/evidence"],
    ["POST", "/api/findings//evidence"],
    ["POST", "//api/engagements"],
    ["POST", "/api/engagements/cm1/../../users"],
    ["DELETE", "/api/engagements"],
    ["PUT", "/api/engagements/cm1/status"],
    ["POST", "/api/engagements/cm1/findings/import"],
    ["POST", "/api/plugins"],
    ["PATCH", "/api/plugins/planner"],
    ["DELETE", "/api/plugins/planner"],
    ["PUT", "/api/plugins/planner/run"],
    ["POST", "/"],
    ["PATCH", "/login"],
  ])("refuses %s %s", (method, path) => expect(demoRoute(method, path)).toBeNull());
});

describe("the gate", async () => {
  type Event = { method: string; path: string; headers: Record<string, string>; status?: number; out: Record<string, unknown> };
  let state = "ready";
  const nitro = {
    createError: (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o),
    defineEventHandler: <T>(fn: T) => fn,
    getHeader: (e: Event, name: string) => e.headers[name],
    setResponseHeader: (e: Event, name: string, value: unknown) => void (e.out[name] = value),
    setResponseStatus: (e: Event, status: number) => void (e.status = status),
    demoIs: async () => state,
    demoRoute,
    throttleKey,
    throttle: (_: Event, key: string, o: Parameters<typeof throttleKey>[1]) => throttleKey(`${key}:test`, o),
  };
  for (const [name, fn] of Object.entries(nitro)) vi.stubGlobal(name, fn);
  const handler = (await import("../server/middleware/03.demo")).default as unknown as (e: Event) => Promise<unknown>;

  const ask = async (method: string, path: string, headers: Record<string, string> = {}) => {
    const e: Event = { method, path, headers, out: {} };
    try {
      return { said: await handler(e), status: e.status ?? 200, out: e.out };
    } catch (x) {
      return { said: (x as Error).message, status: (x as { statusCode: number }).statusCode, out: e.out };
    }
  };
  beforeEach(() => {
    state = "ready";
    vi.stubEnv("DEMO", "true");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    for (const k of ["demo:test", "demo-file:test", "demo-file"]) await resetThrottle(k);
  });

  it("allows small relationship edits in the demo but keeps uploads and deletion disabled", async () => {
    const asset = "/api/inventory/assets/cm1";
    const links = asset + "/relationships";
    expect((await ask("POST", links, { "content-type": "application/json" })).status).toBe(200);
    expect((await ask("POST", links, { "content-length": String(256 * 1024 + 1) })).status).toBe(413);
    expect((await ask("POST", links, { "content-type": "multipart/form-data" })).status).toBe(403);
    expect((await ask("DELETE", asset)).status).toBe(403);
    expect((await ask("POST", asset + "/schemas")).status).toBe(403);
  });

  it("isn't there without DEMO", async () => {
    vi.stubEnv("DEMO", "");
    state = "none";
    expect(await ask("POST", "/api/users")).toEqual({ said: undefined, status: 200, out: {} });
  });

  it("lets nobody into an installation that was never made a demo, whatever DEMO says", async () => {
    state = "none";
    for (const [m, p] of [["GET", "/"], ["GET", "/api/findings"], ["POST", "/api/demo/enter"]] as const) expect((await ask(m, p)).status).toBe(503);
    // So that whoever runs it sees that the server itself is fine.
    expect((await ask("GET", "/api/health")).status).toBe(200);
  });

  it("asks people to wait while it starts over", async () => {
    state = "filling";
    const page = await ask("GET", "/engagements");
    expect(page).toMatchObject({ status: 503, out: { "Retry-After": 10 } });
    expect(page.said).toContain("starting over");
    expect(await ask("GET", "/api/findings")).toMatchObject({ status: 503, said: expect.stringContaining("Try again") });
    expect((await ask("PATCH", "/api/findings/cm1")).status).toBe(503);
  });

  it("lets people read and work, and says what is off", async () => {
    expect(await ask("GET", "/api/findings?q=x")).toMatchObject({ status: 200, out: { "X-Robots-Tag": "noindex, nofollow" } });
    expect((await ask("PATCH", "/api/findings/cm1?x=1", { "content-length": "200" })).status).toBe(200);
    expect(await ask("POST", "/api/users")).toMatchObject({ status: 403, said: expect.stringContaining("off in the demo") });
    expect(await ask("POST", "/api/mcp")).toMatchObject({ status: 403 });
    expect(await ask("POST", "/api/assets", { "content-type": "Multipart/form-data; boundary=x" })).toMatchObject({ status: 403, said: "Files can't be uploaded in the demo." });
  });

  it("takes little at once", async () => {
    expect((await ask("PATCH", "/api/findings/cm1", { "content-length": "300000" })).status).toBe(413);
    expect((await ask("PATCH", "/api/findings/cm1", { "transfer-encoding": "chunked" })).status).toBe(413);
  });

  it("makes only some files for one visitor", async () => {
    for (let i = 0; i < 6; i++) expect((await ask("POST", "/api/engagements/cm1/report/file")).status).toBe(200);
    expect((await ask("POST", "/api/engagements/cm1/deliver")).status).toBe(429);
    expect((await ask("PATCH", "/api/findings/cm1")).status).toBe(200);
  });
});
