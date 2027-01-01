import { clean, cleanText, REMOVED } from "./clean";
import type { AssetRead, EndpointReport } from "./report";

// Route attachments are small, inline JSON. They are never evaluated or dereferenced.
// A scanner has to opt in by supplying a pre-redacted sample. Ignore its raw body.
const privateKey = /(?:password|passwd|passphrase|accesskey|secret|authorization|token|session|cookie|privatekey|apikey|credential|email|phone|address|firstname|lastname|fullname|cardnumber|signature|^pin$|^ssn$)/i;
function checked(value: unknown, limit: number, sample: boolean) {
  let budget = limit;
  function valid(v: unknown, depth: number): boolean {
    if (depth > 24 || --budget < 0) return false;
    if (typeof v === "string") return (budget -= v.length) >= 0;
    if (typeof v !== "object" || !v) return v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
    return Object.entries(v).every(([k, x]) => !["__proto__", "prototype", "constructor"].includes(k) && !/[\u0000-\u001f]/.test(k) && (budget -= k.length) >= 0 && valid(x, depth + 1));
  }
  if (!valid(value, 0)) return;
  const json = JSON.stringify(value, (key, v) => {
    if (sample && privateKey.test(key.replace(/[^a-z]/gi, ""))) return REMOVED;
    if (!sample && (key === "example" || key === "examples" || (key === "default" && !(v && typeof v === "object" && "description" in v)))) return undefined;
    if (typeof v === "string" && (/@\S+\./.test(v) || /^(?:basic|bearer)\s/i.test(v))) return REMOVED;
    return v;
  });
  if (new TextEncoder().encode(json).length > limit) return;
  const safe = clean(JSON.parse(json), { bytes: limit * 4, text: Math.min(limit, 32 * 1024) });
  if (!safe.cut.length && new TextEncoder().encode(JSON.stringify(safe.value)).length <= limit) return safe.value;
}

/** Before proposals, history and writes, on the parsed copy, never on callers' input. */
export function prepareRoutes(asset: AssetRead): string | undefined {
  let size = 0;
  for (const s of asset.services ?? []) {
    if (s.completeRoutesFor !== undefined && (!s.endpoints || !/^[a-z0-9.:-]+$/i.test(s.completeRoutesFor) || s.endpoints.some(e => !e.method || e.host?.toLowerCase() !== s.completeRoutesFor!.toLowerCase())))
      return "A complete route list needs an explicit endpoints array for exactly one host.";
  }
  for (const service of asset.services ?? []) for (const e of service.endpoints ?? []) {
    if (!e.method) {
      if ([e.openapi, e.responseSample, e.apiVersion, e.summary, e.auth, e.routeState].some(v => v !== undefined)) return "Supply a method for an API route.";
      continue;
    }
    const path = (e.path ?? "").split(/[?#]/, 1)[0]!;
    if (!/^\/(?!\/)[^\s\\\u0000-\u001f]*$/.test(path) || (e.host && /[\s\/\\@#?]/.test(e.host))) return "Supply a host name and a path starting with / for the API route.";
    e.path = cleanText(path).text;
    e.kind = "http";
    if (e.summary) e.summary = cleanText(e.summary).text;
    if (e.apiVersion) e.apiVersion = cleanText(e.apiVersion).text;
    // The endpoint already identifies the resource. Avoid keeping query values or URL credentials.
    for (const response of e.responses ?? []) delete response.url;
    if (e.openapi) {
      const operation = checked(e.openapi, 64 * 1024, false);
      if (!operation) return "Supply an inline OpenAPI operation of at most 64 KiB.";
      e.openapi = operation as Record<string, unknown>;
    }
    if (e.responseSample) {
      const sample = checked(e.responseSample, 16 * 1024, true);
      if (!sample) return "Supply a pre-redacted JSON sample of at most 16 KiB.";
      e.responseSample = sample as EndpointReport["responseSample"];
    }
    size += new TextEncoder().encode(JSON.stringify([e.openapi, e.responseSample])).length;
    if (size > 128 * 1024) return "Split the delivery into smaller batches of API route attachments.";
  }
}

export type EndpointData = Pick<EndpointReport, "responses" | "technologies" | "summary" | "auth" | "apiVersion" | "openapi" | "responseSample"> & {
  routeState?: EndpointReport["routeState"];
  reportedAt?: string;
  revision?: number;
  schemaVersion?: number;
  schemaHash?: string;
  schemaAt?: string;
  sampleAt?: string;
};

/** Listings, ordinary JSON exports, agents and history never receive the sample or schema. */
export function routeSummary({ schemaHash: _hash, schemaVersion: _version, revision: _revision, reportedAt: _reportedAt, openapi: _schema, responseSample: _sample, schemaAt: _schemaAt, sampleAt: _sampleAt, ...rest }: EndpointData) {
  return rest;
}
