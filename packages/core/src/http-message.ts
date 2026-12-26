// A raw HTTP message as proof: without the cookies, and without the headers that
// every browser and proxy adds and no reader needs. It runs in the browser, so what
// is left out never leaves it.

/** Sent by every browser, or only about the connection. Origin, Host, Content-Type and Authorization say something, so they stay. */
const REQUEST_NOISE = new RegExp(
  `^(?:${[
    "cookie", "user-agent", "referer", "accept(?:-(?:language|encoding|charset))?", "sec-[\\w-]+", "upgrade-insecure-requests", "priority", "dnt", "save-data",
    "cache-control", "pragma", "if-none-match", "if-modified-since", "connection", "keep-alive", "proxy-connection", "te", "content-length",
    "x-client-data", "traceparent", "tracestate", "baggage", "sentry-trace", "newrelic", "x-(?:request|correlation|trace)-id", "x-(?:b3|datadog)-[\\w-]+",
  ].join("|")})$`,
  "i",
);
/** What servers and the networks before them add. Cache-Control, X-Cache, Server and the security headers can be the finding, so they stay. */
const RESPONSE_NOISE = new RegExp(
  `^(?:${[
    "date", "etag", "last-modified", "vary", "via", "expires", "pragma", "connection", "keep-alive", "accept-ranges", "accept-ch", "content-length", "transfer-encoding",
    "alt-svc", "nel", "report-to", "reporting-endpoints", "server-timing", "priority", "traceparent", "x-(?:request|correlation|trace)-id", "x-runtime",
    "x-served-by", "x-timer", "cf-ray", "x-amz-(?:id-2|request-id|cf-id|cf-pop)", "x-amzn-[\\w-]+", "x-azure-ref", "x-envoy-[\\w-]+", "x-vercel-id", "x-nf-request-id", "fly-request-id",
  ].join("|")})$`,
  "i",
);
/** These decide where a message ends, which is the finding itself in request smuggling. */
const FRAMING = /^(?:content-length|connection|te)$/i;
/** Somebody put this there: a header that carries the attack is the proof. */
const ATTACK = /[<>`']|\$\{|\{\{|\.\.[/\\]|\(\)\s*\{|%(?:0[ad]|00|27|3c)|\bunion\b.+\bselect\b|\bsleep\s*\(/i;

export interface StrippedHttp {
  text: string;
  /** The names of the headers that were left out, each once. */
  removed: string[];
}

/**
 * A request or response without cookies and headers nobody needs. A cookie that is
 * set keeps its name and flags, because those can be the finding. The body stays
 * as it is.
 */
export function stripHttp(raw: string): StrippedHttp {
  const text = raw.replace(/\r\n?/g, "\n");
  const gap = text.search(/\n[ \t]*\n/);
  const [first = "", ...lines] = (gap < 0 ? text : text.slice(0, gap)).split("\n");
  const response = /^\s*HTTP\/\d/.test(first);
  const noise = response ? RESPONSE_NOISE : REQUEST_NOISE;
  const smuggling = !response && lines.some((l) => /^transfer-encoding\s*:/i.test(l));
  const removed = new Map<string, string>();
  const kept: string[] = [];
  let dropping = false;
  for (const line of lines) {
    // A value can go on in the next line.
    if (/^[ \t]+\S/.test(line)) {
      if (!dropping) kept.push(line);
      continue;
    }
    const [, name, value] = /^([\w-]+)[ \t]*:(.*)$/.exec(line) ?? [];
    dropping = !!name && noise.test(name) && !ATTACK.test(value!) && !(smuggling && FRAMING.test(name));
    if (dropping) removed.set(name!.toLowerCase(), name!);
    else if (response && name && /^set-cookie$/i.test(name) && !ATTACK.test(value!)) {
      const short = line.replace(/=([^;]*)/, (all, v: string) => (!v.trim() || v.trim() === "…" ? all : "=…"));
      if (short !== line) removed.set("set-cookie", `the value of ${name}`);
      kept.push(short);
    } else kept.push(line);
  }
  return { text: removed.size ? [first, ...kept].join("\n") + (gap < 0 ? "" : text.slice(gap)) : raw, removed: [...removed.values()] };
}
