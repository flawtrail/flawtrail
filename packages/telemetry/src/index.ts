import { SpanKind, SpanStatusCode, context, defaultTextMapGetter, metrics, propagation, trace, type Attributes, type Histogram, type Gauge, type Meter, type Span } from "@opentelemetry/api";

// How the servers are doing, for the monitoring of whoever runs them: traces and
// metrics over OpenTelemetry (docs/MONITORING.md). Off unless an address is set.
// Then none of the packages that do the work are loaded, and everything here only
// runs what it is given.
//
// This goes to another system, often one that more people can see. So it never
// holds what somebody wrote, looked for or uploaded, who did it, or an address with
// an id or a token in it. Error messages stay out too: they can quote any of that.

/** Seconds. The ones OpenTelemetry advises for requests, and longer ones for jobs. */
const REQUEST = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];
const LONG = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60, 120, 300, 900, 3600];
const TOKENS = [1, 16, 64, 256, 1024, 4096, 16_384, 65_536, 262_144, 1_048_576];

const TIMES = {
  "http.server.request.duration": ["How long requests took to answer.", REQUEST],
  "http.client.request.duration": ["How long other systems took to answer: webhooks, plugins, storage.", REQUEST],
  "app.job.duration": ["How long the worker spent on a job.", LONG],
  "app.plugin.duration": ["How long one run of a plugin took.", LONG],
  "gen_ai.client.operation.duration": ["How long the AI provider took for an answer.", LONG],
} as const;

const GAUGES = {
  "app.check.up": ["Whether a part of the installation works (1) or not (0), as on the status page.", ""],
  "app.queue.waiting": ["Jobs that could have started by now.", "{job}"],
  "app.queue.oldest": ["How long the oldest of them has been waiting.", "s"],
  "app.backup.age": ["Time since the last backup that worked.", "s"],
  "app.live.people": ["Connections to texts that are open for writing.", "{connection}"],
  "app.live.texts": ["Findings and reports that somebody has open for writing.", "{text}"],
} as const;

export type Timing = keyof typeof TIMES;
export type Reading = { value: number; of?: Attributes };

const NAME = "app";
let meter: Meter | null = null;
let running: { stop(): Promise<void> } | null = null;

/** Whether whoever runs this wants telemetry. The standard variables, so any guide for OpenTelemetry applies. */
export function telemetryWanted(env: NodeJS.ProcessEnv = process.env): boolean {
  if (/^true$/i.test(env.OTEL_SDK_DISABLED ?? "")) return false;
  return ["OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT"].some((name) => !!env[name]?.trim());
}

export async function startTelemetry(o: { service: "web" | "worker"; version: string }): Promise<void> {
  if (running || !telemetryWanted()) return;
  const { start } = await import("./start");
  running = start(o);
  meter = metrics.getMeter(NAME);
}

/** Sends what is left. */
export async function stopTelemetry(): Promise<void> {
  const last = running;
  running = meter = null;
  await last?.stop();
}

const histograms = new Map<string, Histogram>();
const gauges = new Map<string, Gauge>();

export function record(name: Timing, seconds: number, of: Attributes = {}): void {
  if (!meter) return;
  const [description, explicitBucketBoundaries] = TIMES[name];
  if (!histograms.has(name)) histograms.set(name, meter.createHistogram(name, { description, unit: "s", advice: { explicitBucketBoundaries: [...explicitBucketBoundaries] } }));
  histograms.get(name)!.record(seconds, of);
}

export function recordTokens(tokens: { input: number; output: number }, of: Attributes): void {
  if (!meter) return;
  const name = "gen_ai.client.token.usage";
  if (!histograms.has(name)) histograms.set(name, meter.createHistogram(name, { description: "Tokens per answer of the AI provider.", unit: "{token}", advice: { explicitBucketBoundaries: TOKENS } }));
  for (const [type, count] of Object.entries(tokens)) histograms.get(name)!.record(count, { ...of, "gen_ai.token.type": type });
}

/** What it is right now, said whenever it is known. */
export function set(name: keyof typeof GAUGES, value: number, of: Attributes = {}): void {
  if (!meter) return;
  const [description, unit] = GAUGES[name];
  if (!gauges.has(name)) gauges.set(name, meter.createGauge(name, { description, unit }));
  gauges.get(name)!.record(value, of);
}

/** What it is right now, read each time it is sent. Call it after startTelemetry. */
export function watch(names: (keyof typeof GAUGES)[], read: () => Promise<Partial<Record<keyof typeof GAUGES, Reading[]>>> | Partial<Record<keyof typeof GAUGES, Reading[]>>): void {
  if (!meter) return;
  const all = names.map((name) => [name, meter!.createObservableGauge(name, { description: GAUGES[name][0], unit: GAUGES[name][1] })] as const);
  meter.addBatchObservableCallback(
    async (result) => {
      // Without a database there is nothing to say; the next time there may be.
      const now = await Promise.resolve().then(read).catch(() => ({}) as Awaited<ReturnType<typeof read>>);
      for (const [name, gauge] of all) for (const r of now[name] ?? []) result.observe(gauge, r.value, r.of);
    },
    all.map(([, gauge]) => gauge),
  );
}

/** What kind of error it was and where in the code, without its message. */
export function errorType(e: unknown): string {
  if (!(e instanceof Error)) return typeof e;
  // Errors of the database have it as sqlState.
  const { code, sqlState = code } = e as { code?: unknown; sqlState?: unknown };
  return [e.name || "Error", typeof sqlState === "string" || typeof sqlState === "number" ? sqlState : ""].filter(Boolean).join(" ").slice(0, 100);
}

function fail(span: Span, e: unknown) {
  const type = errorType(e);
  const places = e instanceof Error ? (e.stack ?? "").split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 12) : [];
  span.setAttribute("error.type", type);
  span.addEvent("exception", { "exception.type": type, "exception.stacktrace": [type, ...places].join("\n") });
  span.setStatus({ code: SpanStatusCode.ERROR });
}

/** A piece of work as a step in the trace. The run can add what it finds out. */
export async function step<T>(name: string, attributes: Attributes, run: (span: Span) => Promise<T> | T, kind: SpanKind = SpanKind.INTERNAL): Promise<T> {
  return trace.getTracer(NAME).startActiveSpan(name, { attributes, kind }, async (span) => {
    try {
      return await run(span);
    } catch (e) {
      fail(span, e);
      throw e;
    } finally {
      span.end();
    }
  });
}

/** The same, with its time as a metric too. `outcome` can add what only the result tells. */
export async function timed<T>(metric: Timing, name: string, attributes: Attributes, run: (span: Span) => Promise<T> | T, o: { kind?: SpanKind; outcome?(result: T): Attributes } = {}): Promise<T> {
  const started = performance.now();
  let more: Attributes = {};
  try {
    return await step(
      name,
      attributes,
      async (span) => {
        const result = await run(span);
        more = o.outcome?.(result) ?? {};
        span.setAttributes(more);
        return result;
      },
      o.kind,
    );
  } catch (e) {
    more = { "error.type": errorType(e) };
    throw e;
  } finally {
    record(metric, (performance.now() - started) / 1000, { ...attributes, ...more });
  }
}

/**
 * A query to the database, as a step of whatever asked for it. Its SQL has a $1 in place of every value. Returns what to
 * call when it is over. One that belongs to nothing isn't kept: looking for work every second would fill a store.
 */
export function query(name: string, sql: string): ((failed: boolean) => void) | undefined {
  if (!trace.getActiveSpan()) return;
  const span = trace.getTracer(NAME).startSpan(name, { kind: SpanKind.CLIENT, attributes: { "db.system.name": "postgresql", "db.query.text": sql } });
  return (failed) => {
    if (failed) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  };
}

/** A request to another system. Only the host is told: the rest of an address can hold a key. */
export function outgoing<T extends { status: number }>(method: string, url: URL, run: () => Promise<T>): Promise<T> {
  return timed("http.client.request.duration", method, { "http.request.method": method, "server.address": url.hostname }, run, { kind: SpanKind.CLIENT, outcome: (r) => ({ "http.response.status_code": r.status }) });
}

/**
 * A request to this server. `after` is asked once it is over, because only then is it
 * known which route it was. One that the server asks of itself while it draws a page
 * is a step of that page and doesn't count as a visit.
 */
export async function incoming<T>(method: string, headers: Record<string, string | string[] | undefined> | null, run: () => Promise<T> | T, after: (e?: unknown) => { route: string; status: number }): Promise<T> {
  const inside = !!trace.getActiveSpan();
  const from = inside || !headers ? context.active() : propagation.extract(context.active(), headers, defaultTextMapGetter);
  const started = performance.now();
  return context.with(from, () =>
    trace.getTracer(NAME).startActiveSpan(method, { kind: inside ? SpanKind.INTERNAL : SpanKind.SERVER, attributes: { "http.request.method": method } }, async (span) => {
      let error: unknown;
      try {
        return await run();
      } catch (e) {
        error = e;
        throw e;
      } finally {
        const { route, status } = after(error);
        const of = { "http.route": route, "http.response.status_code": status };
        span.updateName(`${method} ${route}`).setAttributes(of);
        if (status >= 500) fail(span, error ?? new Error());
        span.end();
        if (!inside) record("http.server.request.duration", (performance.now() - started) / 1000, { "http.request.method": method, ...of, ...(status >= 500 && { "error.type": error ? errorType(error) : String(status) }) });
      }
    }),
  );
}

/** For a line in the log: finds the trace that belongs to it. */
export function traceId(): string | undefined {
  const id = trace.getActiveSpan()?.spanContext();
  return id && trace.isSpanContextValid(id) ? id.traceId : undefined;
}
