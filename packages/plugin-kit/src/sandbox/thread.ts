import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parentPort } from "node:worker_threads";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSDeferredPromise, type QuickJSHandle } from "quickjs-emscripten-core";
import { MAX_ASKED_CHARS, MAX_LOG_CHARS, MAX_LOG_LINES } from "./limits.ts";
import type { FromPlugin, RunFailureKind, RunRequest, ToPlugin } from "./protocol.ts";
import { cvssScore } from "./cvss.ts";
import { parseXml } from "./xml.ts";

// The thread one run of a plugin happens in. The plugin's code is executed by
// QuickJS, a JavaScript engine compiled to WebAssembly: it has no Node, no
// files and no network, only the functions defined here. The thread is used
// once and thrown away, and whoever started it can end it at any moment.

const PRELUDE = readFileSync(new URL("./prelude.js", import.meta.url), "utf8");
const MB = 1024 * 1024;
const port = parentPort!;
const send = (m: FromPlugin) => port.postMessage(m);

/** Functions that answer at once. They get text and give text; none can reach anything. */
const SYNC: Record<string, (text: string) => unknown> = {
  xml: parseXml,
  sha256: (s) => createHash("sha256").update(s).digest("hex"),
  uuid: () => randomUUID(),
  cvss: cvssScore,
  btoa: (s) => {
    if (/[^\x00-\xff]/.test(s)) throw new Error("btoa only takes characters up to 255. Encode the text first.");
    return Buffer.from(s, "latin1").toString("base64");
  },
  atob: (s) => Buffer.from(s, "base64").toString("latin1"),
  url: (json) => {
    const [url, base] = JSON.parse(json) as [string, string | null];
    const u = URL.parse(url, base ?? undefined);
    if (!u) throw new Error("That isn't a valid address.");
    const { protocol, host, hostname, port: p, pathname, search, hash, origin } = u;
    return { protocol, host, hostname, port: p, pathname, search, hash, origin };
  },
};

class Stopped extends Error {
  kind: RunFailureKind;
  constructor(kind: RunFailureKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

async function run(quickjs: Awaited<ReturnType<typeof newQuickJSWASMModuleFromVariant>>, r: RunRequest): Promise<void> {
  const runtime = quickjs.newRuntime({ memoryLimitBytes: r.limits.memoryMb * MB, maxStackSizeBytes: MB });
  let used = 0;
  let from = 0;
  let outOfTime = false;
  runtime.setInterruptHandler(() => {
    outOfTime ||= used + performance.now() - from > r.limits.cpuMs;
    return outOfTime;
  });
  /** Everything the plugin executes goes through here, so its time is counted. */
  const timed = <T>(work: () => T): T => {
    from = performance.now();
    try {
      return work();
    } finally {
      used += performance.now() - from;
    }
  };
  const cpuMs = () => Math.round(used);

  const ctx: QuickJSContext = runtime.newContext();
  const text = (h: QuickJSHandle) => ctx.getString(h);
  const define = (name: string, value: QuickJSHandle) => value.consume((h) => ctx.setProp(ctx.global, name, h));

  let failure: Stopped | null = null;
  const settle = Promise.withResolvers<string>();
  const stop = (e: Stopped) => {
    failure ??= e;
    settle.reject(failure);
  };
  /** What QuickJS threw, as words. */
  const explain = (h: QuickJSHandle): Stopped => {
    const e = h.consume((x) => ctx.dump(x)) as { name?: string; message?: string; stack?: string } | string | undefined;
    const { name = "Error", message = String(e ?? "Unknown error"), stack = "" } = e && typeof e === "object" ? e : {};
    if (outOfTime) return new Stopped("limit", `It used more than ${r.limits.cpuMs / 1000} seconds of computing time.`);
    if (/out of memory/i.test(message)) return new Stopped("limit", `It used more than ${r.limits.memoryMb} MB of memory.`);
    const s = new Stopped(name === "MissingHandler" ? "missing" : "handler", name === "Error" || name === "MissingHandler" || name === "FlawtrailError" ? message : `${name}: ${message}`);
    s.stack = stack;
    return s;
  };

  const waiting = new Map<number, { promise: QuickJSDeferredPromise; chars: number }>();
  let asked = 0;
  /** Lets the plugin continue until it waits for something again. */
  const pump = () => {
    const done = timed(() => runtime.executePendingJobs());
    if (done.error) return stop(explain(done.error));
    // Afterwards: the answer arrives a moment after the last job has run.
    setImmediate(() => {
      if (!waiting.size && !finished) stop(new Stopped("handler", "It stopped halfway: something it waits for never happens."));
    });
  };

  let calls = 0;
  let lines = 0;
  let finished = false;
  define("__call", ctx.newFunction("__call", (method, args) => {
    if (++calls > r.limits.calls) {
      stop(new Stopped("limit", `It made more than ${r.limits.calls} calls to Flawtrail in one run.`));
      return ctx.undefined;
    }
    if (ctx.typeof(method) !== "string" || ctx.typeof(args) !== "string") {
      stop(new Stopped("handler", "Use flawtrail to ask for something."));
      return ctx.undefined;
    }
    // Looked at before it is copied out of the plugin's own memory.
    const chars = [method, args].reduce((n, h) => n + ctx.getProp(h, "length").consume((l) => ctx.getNumber(l)), 0);
    asked += chars;
    if (asked > MAX_ASKED_CHARS) {
      stop(new Stopped("limit", `It asked Flawtrail for too much at once: ${MAX_ASKED_CHARS / MB} million characters at most.`));
      return ctx.undefined;
    }
    const promise = ctx.newPromise();
    waiting.set(calls, { promise, chars });
    send({ type: "call", id: calls, method: text(method), args: text(args) });
    return promise.handle;
  }));
  define("__sync", ctx.newFunction("__sync", (name, input) => {
    let out: string;
    try {
      const f = Object.hasOwn(SYNC, text(name)) ? SYNC[text(name)]! : null;
      if (!f) throw new Error("No such function.");
      out = JSON.stringify({ value: f(text(input)) });
    } catch (e) {
      out = JSON.stringify({ error: { message: (e as Error).message, code: "invalid" } });
    }
    return ctx.newString(out);
  }));
  define("__log", ctx.newFunction("__log", (level, message) => {
    if (lines++ > MAX_LOG_LINES) return;
    const l = text(level);
    send({ type: "log", level: l === "warn" || l === "error" ? l : "info", message: lines > MAX_LOG_LINES ? "Later lines were left out." : text(message).slice(0, MAX_LOG_CHARS) });
  }));
  define("__context", ctx.newString(JSON.stringify(r.context)));

  port.on("message", (m: ToPlugin) => {
    if (m.type !== "answer" || failure) return;
    const call = waiting.get(m.id);
    if (!call) return;
    waiting.delete(m.id);
    asked -= call.chars;
    ctx.newString(m.json).consume((h) => call.promise.resolve(h));
    pump();
  });

  const evaluate = (code: string, file: string) => {
    const out = timed(() => ctx.evalCode(code, file));
    if (out.error) throw explain(out.error);
    out.value.dispose();
  };
  try {
    evaluate(PRELUDE, "flawtrail.js");
    evaluate(r.code, "plugin.js");
    const started = timed(() => ctx.getProp(ctx.global, "__run").consume((f) => {
      const args = [r.kind, r.name, r.input].map((s) => ctx.newString(s));
      const out = ctx.callFunction(f, ctx.undefined, ...args);
      for (const a of args) a.dispose();
      return out;
    }));
    if (started.error) throw explain(started.error);
    void started.value.consume((p) => ctx.resolvePromise(p)).then((out) => {
      finished = true;
      if (out.error) return stop(explain(out.error));
      settle.resolve(out.value.consume(text));
    });
    pump();
    const result = await settle.promise;
    if (result.length > r.limits.resultChars) throw new Stopped("limit", "Its answer is too large.");
    send({ type: "done", result, cpuMs: cpuMs() });
  } catch (e) {
    const s = e instanceof Stopped ? e : new Stopped(outOfTime ? "limit" : "host", outOfTime ? `It used more than ${r.limits.cpuMs / 1000} seconds of computing time.` : "The sandbox stopped working.");
    if (s.kind === "host") console.error("[sandbox]", e);
    send({ type: "failed", kind: s.kind, message: s.message.slice(0, 1000), stack: (s.kind === "handler" ? (s.stack ?? "") : "").slice(0, 4000), cpuMs: cpuMs() });
  }
  // The runtime isn't freed: the thread ends here, and its memory with it.
}

const quickjs = await newQuickJSWASMModuleFromVariant(variant);
port.once("message", (m: ToPlugin) => {
  if (m.type === "run") void run(quickjs, m.run);
});
port.postMessage({ type: "ready" });
