import { DiagLogLevel, context, diag, metrics, propagation, trace, type Attributes, type Context, type DiagLogger, type Link, type SpanKind } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { defaultResource, detectResources, envDetector, resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { AlwaysOffSampler, AlwaysOnSampler, BatchSpanProcessor, ParentBasedSampler, SamplingDecision, TraceIdRatioBasedSampler, TracerProvider, type Sampler, type SamplingResult } from "@opentelemetry/sdk-trace";
import { PrismaInstrumentation } from "@prisma/instrumentation";
import { hostname } from "node:os";

// The part that does the work, loaded only when telemetry is on (see index.ts).
// The exporters read the address, headers and timeouts from the standard variables.

/** OTEL_TRACES_SAMPLER, which only OpenTelemetry's own all-in-one package reads. */
function samplerFrom(env: NodeJS.ProcessEnv): Sampler {
  const share = Number(env.OTEL_TRACES_SAMPLER_ARG);
  const name = env.OTEL_TRACES_SAMPLER || "parentbased_always_on";
  const root = name.endsWith("always_off") ? new AlwaysOffSampler() : name.endsWith("traceidratio") ? new TraceIdRatioBasedSampler(share >= 0 && share <= 1 ? share : 1) : new AlwaysOnSampler();
  return name.startsWith("parentbased_") ? new ParentBasedSampler({ root }) : root;
}

/** Looking for work every second would fill a store with queries that belong to nothing. */
class PartOfSomething implements Sampler {
  constructor(private readonly rest: Sampler) {}
  shouldSample(c: Context, traceId: string, name: string, kind: SpanKind, attributes: Attributes, links: Link[]): SamplingResult {
    if (name.startsWith("prisma:") && !trace.getSpanContext(c)) return { decision: SamplingDecision.NOT_RECORD };
    return this.rest.shouldSample(c, traceId, name, kind, attributes, links);
  }
  toString() {
    return `PartOfSomething(${this.rest})`;
  }
}

/** Says that nothing arrives, but not every few seconds. */
function quietLogger(): DiagLogger {
  let last = -Infinity;
  const say = (message: string) => {
    if (performance.now() - last < 10 * 60_000) return;
    last = performance.now();
    console.error("[telemetry]", message.slice(0, 300));
  };
  const nothing = () => undefined;
  return { error: say, warn: say, info: nothing, debug: nothing, verbose: nothing };
}

export function start(o: { service: string; version: string }): { stop(): Promise<void> } {
  diag.setLogger(quietLogger(), { logLevel: DiagLogLevel.WARN });
  const resource = defaultResource()
    .merge(resourceFromAttributes({ "service.namespace": "flawtrail", "service.name": `flawtrail-${o.service}`, "service.version": o.version, "service.instance.id": hostname() }))
    // OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES have the last word.
    .merge(detectResources({ detectors: [envDetector] }));
  // With an address for only one of the two, the other would go looking on this machine.
  const goes = (what: "TRACES" | "METRICS") => !!(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() || process.env[`OTEL_EXPORTER_OTLP_${what}_ENDPOINT`]?.trim());
  const tracerProvider = new TracerProvider({ resource, sampler: new PartOfSomething(samplerFrom(process.env)), spanProcessors: goes("TRACES") ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })] : [] });
  trace.setGlobalTracerProvider(tracerProvider);
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  const every = Number(process.env.OTEL_METRIC_EXPORT_INTERVAL) || 60_000;
  const meterProvider = new MeterProvider({ resource, readers: goes("METRICS") ? [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: every, exportTimeoutMillis: Math.min(every, 30_000) })] : [] });
  metrics.setGlobalMeterProvider(meterProvider);

  // The queries come with their SQL, where every value is a $1. What Prisma does around them isn't worth keeping.
  const prisma = new PrismaInstrumentation({ ignoreSpanTypes: ["prisma:client:serialize", "prisma:client:compile", "prisma:client:connect"] });
  prisma.setTracerProvider(tracerProvider);
  prisma.enable();
  const node = new RuntimeNodeInstrumentation();
  node.setMeterProvider(meterProvider);
  node.enable();

  return {
    async stop() {
      node.disable();
      prisma.disable();
      await Promise.allSettled([tracerProvider.shutdown(), meterProvider.shutdown()]);
    },
  };
}
