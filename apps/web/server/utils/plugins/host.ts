import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { createInterface } from "node:readline";
import { CheckError } from "@flawtrail/db";
import { toLine, type FromPlugin, type LogLevel, type RunRequest } from "@flawtrail/plugin-kit/protocol";

// The connection to the plugin host (apps/plugin-host). Flawtrail opens it and
// answers what the plugin asks over it, so the host never needs to reach
// Flawtrail or hold a key to it.

export type Outcome = { ok: true; result: string; cpuMs: number } | { ok: false; kind: "handler" | "limit" | "missing" | "host"; message: string; cpuMs: number };

/** Where the plugin host is; null when nobody set one up. */
export function pluginHost(): URL | null {
  const raw = process.env.PLUGIN_HOST_URL?.trim() || (import.meta.dev ? "http://127.0.0.1:3010" : "");
  return URL.parse(raw);
}

/** Calls of one run that are answered at the same time. The others wait, so a plugin can't take the whole database for itself. */
const AT_ONCE = 5;

const hostFailure = (message: string): Outcome => ({ ok: false, kind: "host", message, cpuMs: 0 });

export function runOnHost(run: RunRequest, o: { answer(method: string, args: string): Promise<string>; log(level: LogLevel, message: string): void }): Promise<Outcome> {
  const host = pluginHost();
  if (!host) return Promise.resolve(hostFailure("No plugin host is set up. A server administrator has to set PLUGIN_HOST_URL."));
  return new Promise((resolve) => {
    const token = process.env.PLUGIN_HOST_TOKEN;
    const req = (host.protocol === "https:" ? httpsRequest : httpRequest)(new URL("/run", host), {
      method: "POST",
      headers: { "content-type": "application/x-ndjson", ...(token && { authorization: `Bearer ${token}` }) },
      agent: false,
      // The host keeps the plugin's time; this is for a host that stopped answering.
      signal: AbortSignal.timeout(run.limits.wallMs + 60_000),
    });
    const end = (outcome: Outcome) => {
      resolve(outcome);
      req.destroy();
    };
    req.on("error", () => end(hostFailure("The plugin host isn't responding.")));
    req.on("response", (res) => {
      if (res.statusCode !== 200) return end(hostFailure(res.statusCode === 503 ? "Too many plugins are running. Try again in a moment." : `The plugin host answered with status ${res.statusCode}.`));
      const stopped = () => end(hostFailure("The plugin host stopped before the plugin finished."));
      const waiting: Extract<FromPlugin, { type: "call" }>[] = [];
      let busy = 0;
      const next = async () => {
        if (busy >= AT_ONCE || !req.writable) return;
        const call = waiting.shift();
        if (!call) return;
        busy++;
        try {
          const json = await o.answer(call.method, call.args);
          if (req.writable) req.write(toLine({ type: "answer", id: call.id, json }));
        } catch (e) {
          console.error("[plugins] no answer to", call.method, e);
          end(hostFailure("Flawtrail couldn't answer the plugin."));
        } finally {
          busy--;
          void next();
        }
      };
      const lines = createInterface({ input: res, crlfDelay: Infinity });
      lines.on("line", (line) => {
        let m: Extract<FromPlugin, { type: "call" | "log" }> | { type: "end"; outcome: Outcome };
        try {
          m = JSON.parse(line);
        } catch {
          // Half a line: it was cut off.
          return stopped();
        }
        if (m.type === "log") o.log(m.level, m.message);
        else if (m.type === "end") end(m.outcome);
        else void (waiting.push(m), next());
      });
      // A connection that breaks ends in any of these. Without an answer the page would wait for ever.
      for (const of of [lines, res]) for (const event of ["error", "close"]) of.on(event, stopped);
    });
    req.write(toLine({ type: "run", run }));
  });
}

/** For the status page. */
export async function checkPluginHost(): Promise<void> {
  const host = pluginHost();
  if (!host) throw new CheckError("PLUGIN_HOST_URL isn't set.");
  const r = await fetch(new URL("/health", host), { signal: AbortSignal.timeout(5000), redirect: "error" });
  await r.body?.cancel();
  if (!r.ok) throw new CheckError(`It answered with status ${r.status}.`);
}
