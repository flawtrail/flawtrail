import { Worker } from "node:worker_threads";
import type { FromPlugin, LogLevel, RunFailureKind, RunRequest } from "./protocol.ts";

export * from "./limits.ts";
export type * from "./protocol.ts";

// Runs plugin code, one thread per run. A few threads are started ahead of
// time so nobody waits for that, and none is ever used twice.

export type RunOutcome =
  | { ok: true; result: string; cpuMs: number }
  | { ok: false; kind: RunFailureKind; message: string; stack: string; cpuMs: number };

export interface RunHandlers {
  /** Answers a call from the plugin with { value } or { error: { message, code } }, as JSON. */
  answer(method: string, args: string): Promise<string>;
  log(level: LogLevel, message: string): void;
  signal?: AbortSignal;
}

function start(): { worker: Worker; ready: Promise<void> } {
  const worker = new Worker(new URL("./thread.ts", import.meta.url), {
    // Nothing of the process reaches the thread: no environment, no loader flags.
    env: {},
    execArgv: [],
    stdin: false,
    resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64 },
  });
  // It must not keep the process alive while it waits for work.
  worker.unref();
  const ready = new Promise<void>((resolve, reject) => {
    worker.once("message", () => resolve());
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("The sandbox thread ended before it was used.")));
  });
  ready.catch(() => undefined);
  return { worker, ready };
}

export class Sandbox {
  #spare: ReturnType<typeof start>[] = [];
  #running = 0;
  #queue: (() => void)[] = [];
  #size: number;
  #max: number;

  /** `spare`: threads kept ready. `max`: runs at the same time. */
  constructor({ spare = 1, max = 4 } = {}) {
    this.#size = spare;
    this.#max = max;
    this.#fill();
  }

  #fill() {
    while (this.#spare.length < this.#size) this.#spare.push(start());
  }

  get waiting() {
    return this.#queue.length;
  }

  async run(request: RunRequest, handlers: RunHandlers): Promise<RunOutcome> {
    if (this.#running >= this.#max) await new Promise<void>((next) => this.#queue.push(next));
    this.#running++;
    try {
      return await this.#runNow(request, handlers);
    } finally {
      this.#running--;
      this.#queue.shift()?.();
    }
  }

  async #runNow(request: RunRequest, handlers: RunHandlers): Promise<RunOutcome> {
    const { worker, ready } = this.#spare.shift() ?? start();
    this.#fill();
    const failed = (kind: RunFailureKind, message: string): RunOutcome => ({ ok: false, kind, message, stack: "", cpuMs: 0 });
    let timer: NodeJS.Timeout | undefined;
    try {
      await ready;
      worker.ref();
      return await new Promise<RunOutcome>((resolve) => {
        const { wallMs } = request.limits;
        timer = setTimeout(() => resolve(failed("limit", `It took longer than ${wallMs / 1000} seconds.`)), wallMs);
        handlers.signal?.addEventListener("abort", () => resolve(failed("host", "The run was cancelled.")), { once: true });
        worker.on("error", (e) => resolve(failed((e as { code?: string }).code === "ERR_WORKER_OUT_OF_MEMORY" ? "limit" : "host", (e as { code?: string }).code === "ERR_WORKER_OUT_OF_MEMORY" ? "It used too much memory." : "The sandbox stopped working.")));
        worker.on("exit", () => resolve(failed("host", "The sandbox stopped working.")));
        worker.on("message", (m: FromPlugin) => {
          if (m.type === "done") resolve({ ok: true, result: m.result, cpuMs: m.cpuMs });
          else if (m.type === "failed") resolve({ ok: false, kind: m.kind, message: m.message, stack: m.stack, cpuMs: m.cpuMs });
          else if (m.type === "log") handlers.log(m.level, m.message);
          else {
            const { id } = m;
            handlers.answer(m.method, m.args).then(
              (json) => worker.postMessage({ type: "answer", id, json }),
              () => worker.postMessage({ type: "answer", id, json: JSON.stringify({ error: { message: "Flawtrail couldn't do this.", code: "failed" } }) }),
            );
          }
        });
        worker.postMessage({ type: "run", run: request });
      });
    } catch {
      return failed("host", "The sandbox couldn't start.");
    } finally {
      clearTimeout(timer);
      void worker.terminate();
    }
  }

  async close(): Promise<void> {
    this.#size = 0;
    await Promise.all(this.#spare.splice(0).map((s) => s.worker.terminate()));
  }
}
