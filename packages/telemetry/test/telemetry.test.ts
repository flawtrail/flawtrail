import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { context, diag, metrics, propagation, trace } from "@opentelemetry/api";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { errorType, incoming, outgoing, query, record, recordTokens, set, startTelemetry, step, stopTelemetry, telemetryWanted, timed, traceId, watch } from "../src/index";

// A collector that keeps what it is sent. Text in protobuf is readable as it is,
// so looking for a word in the bytes is enough to know that it was sent.
let collector: Server;
const got: { path: string; text: string; headers: Record<string, unknown> }[] = [];
const sent = (path: string) => got.filter((g) => g.path === path).map((g) => g.text).join("\n");

const SECRET = "Stored XSS in the invoice of Kari Nordmann";
class SqlQueryError extends Error {
  override name = "SqlQueryError";
  sqlState = "23505";
}

beforeAll(async () => {
  collector = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (part: Buffer) => parts.push(part));
    req.on("end", () => {
      got.push({ path: req.url!, text: Buffer.concat(parts).toString("utf8"), headers: req.headers });
      res.writeHead(200, { "content-type": "application/x-protobuf" }).end();
    });
  });
  await new Promise<void>((done) => collector.listen(0, "127.0.0.1", done));
});
afterAll(() => collector.close());
beforeEach(() => void (got.length = 0));

describe("without an address", () => {
  it("is off, and only runs what it is given", async () => {
    expect(telemetryWanted({})).toBe(false);
    expect(telemetryWanted({ OTEL_EXPORTER_OTLP_ENDPOINT: " " })).toBe(false);
    expect(telemetryWanted({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://a:4318", OTEL_SDK_DISABLED: "true" })).toBe(false);
    expect(telemetryWanted({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://a:4318/v1/traces" })).toBe(true);
    await startTelemetry({ service: "web", version: "1.0.0" });
    record("app.job.duration", 1);
    set("app.check.up", 1);
    watch(["app.queue.oldest"], () => ({}));
    expect(await timed("app.job.duration", "job pdf", {}, () => 7)).toBe(7);
    await expect(step("a", {}, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(traceId()).toBeUndefined();
  });
});

describe("with an address", () => {
  beforeAll(async () => {
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", `http://127.0.0.1:${(collector.address() as AddressInfo).port}`);
    vi.stubEnv("OTEL_EXPORTER_OTLP_HEADERS", "authorization=Basic%20abc");
    vi.stubEnv("OTEL_RESOURCE_ATTRIBUTES", "deployment.environment.name=test-room");
    await startTelemetry({ service: "worker", version: "9.8.7" });
  });

  it("sends traces and metrics, and nothing that people wrote", async () => {
    set("app.check.up", 0, { "check.name": "browser" });
    watch(["app.queue.waiting", "app.queue.oldest"], async () => ({ "app.queue.waiting": [{ value: 3, of: { "job.type": "pdf" } }], "app.queue.oldest": [{ value: 12 }] }));
    recordTokens({ input: 100, output: 20 }, { "gen_ai.provider.name": "anthropic" });
    await outgoing("POST", new URL("https://hooks.example/services/T0/SECRETPATH?key=SECRETQUERY"), async () => ({ status: 204 }));
    const failing = timed("app.job.duration", "job pdf", { "job.type": "pdf" }, () => step("print", {}, () => Promise.reject(new SqlQueryError(SECRET))));
    await expect(failing).rejects.toThrow(SECRET);

    await step("read", {}, () => query("select Finding", 'SELECT "title" FROM "public"."Finding" WHERE "id" = $1')!(false));
    // Nobody asked for this one.
    expect(query("select Job", 'SELECT "id" FROM "public"."Job"')).toBeUndefined();

    let inner: string | undefined;
    let outer: string | undefined;
    await incoming(
      "GET",
      null,
      async () => {
        outer = traceId();
        // What the server asks of itself while it draws the page.
        await incoming("GET", null, () => void (inner = traceId()), () => ({ route: "/api/findings/:id", status: 200 }));
      },
      () => ({ route: "/findings/:id", status: 200 }),
    );
    expect(outer).toMatch(/^[0-9a-f]{32}$/);
    expect(inner).toBe(outer);
    await stopTelemetry();

    const traces = sent("/v1/traces");
    const metrics = sent("/v1/metrics");
    expect(got[0]!.headers.authorization).toBe("Basic abc");
    for (const word of ["flawtrail-worker", "9.8.7", "test-room", "job pdf", "print", "GET /findings/:id", "GET /api/findings/:id", "hooks.example", "SqlQueryError 23505", "select Finding", 'WHERE "id" = $1']) expect(traces).toContain(word);
    for (const word of ["app.job.duration", "app.check.up", "browser", "app.queue.waiting", "app.queue.oldest", "gen_ai.client.token.usage", "http.server.request.duration", "/findings/:id"]) expect(metrics).toContain(word);
    // The question of the page to itself isn't a visit.
    expect(metrics).not.toContain("/api/findings/:id");
    for (const all of [traces, metrics]) for (const word of [SECRET, "Nordmann", "SECRETPATH", "SECRETQUERY"]) expect(all).not.toContain(word);
  });
});

describe("errorType", () => {
  it("names the kind of error, never its message", () => {
    expect(errorType(new SqlQueryError(SECRET))).toBe("SqlQueryError 23505");
    expect(errorType(new TypeError(SECRET))).toBe("TypeError");
    expect(errorType(SECRET)).toBe("string");
  });
});

describe("with an address for traces only", () => {
  it("sends no metrics anywhere", async () => {
    for (const api of [trace, metrics, context, propagation, diag]) api.disable();
    const base = `http://127.0.0.1:${(collector.address() as AddressInfo).port}`;
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", `${base}/only/traces`);
    const elsewhere = vi.spyOn(console, "error");
    await startTelemetry({ service: "web", version: "1.0.0" });
    await timed("app.job.duration", "job pdf", {}, () => 1);
    await stopTelemetry();
    expect(got.map((g) => g.path)).toEqual(["/only/traces"]);
    expect(elsewhere).not.toHaveBeenCalled();
  });
});
