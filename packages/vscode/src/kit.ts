import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { dirname } from "node:path";
import { createInterface } from "node:readline";

/** What the kit says when it can't do what it was asked. */
export class KitError extends Error {}
/** Somebody stopped it. */
export class Stopped extends Error {}

export interface Running {
  /** The page, with the key that opens it. It belongs in no log. */
  url: string;
  /** Says why when it ends by itself, and nothing when it was stopped. */
  ended: Promise<string | undefined>;
  stop: () => Promise<void>;
}
interface Options {
  signal?: AbortSignal;
  /** Hears each line about how far it is. */
  told?: (line: string) => void;
}

/** How long one gets to end by itself. VS Code waits five seconds for an extension that stops. */
const PATIENCE = 4000;

/** The theme kit as a program of its own, run by the Node that VS Code has. */
export class Kit {
  /** What runs, with its exit code once it has ended. */
  readonly #children = new Map<ChildProcess, Promise<number | null>>();
  readonly #starter: string;
  readonly #cli: string;
  readonly #env: () => Record<string, string>;

  constructor(starter: string, cli: string, env: () => Record<string, string> = () => ({})) {
    this.#starter = starter;
    this.#cli = cli;
    this.#env = env;
  }

  /** Runs a command to its end, and gives what it answers with --json. */
  async run<T>(args: string[], { signal, told }: Options = {}): Promise<T> {
    signal?.throwIfAborted();
    const { child, ended } = this.#start(args);
    const stop = () => void this.#stop(child);
    signal?.addEventListener("abort", stop, { once: true });
    let out = "";
    child.stdout!.setEncoding("utf8").on("data", (d: string) => (out += d));
    const said = lastWords(child, told);
    const code = await ended.finally(() => signal?.removeEventListener("abort", stop));
    if (signal?.aborted || code === null) throw new Stopped();
    return answer<T>(out, said());
  }

  /** Shows a theme on a page of its own until it is stopped. */
  async dev(folder: string, signal?: AbortSignal, more: string[] = []): Promise<Running> {
    signal?.throwIfAborted();
    const { child, ended } = this.#start(["dev", folder, "--in-editor", "--port=0", ...more]);
    const said = lastWords(child);
    let stopped = false;
    const stop = () => ((stopped = true), this.#stop(child));
    const early = () => void stop();
    signal?.addEventListener("abort", early, { once: true });
    const first = await Promise.race([new Promise<string>((done) => createInterface({ input: child.stdout! }).once("line", done)), ended.then(() => "")]);
    signal?.removeEventListener("abort", early);
    if (stopped) throw new Stopped();
    return { url: answer<{ url: string }>(first, said()).url, ended: ended.then(() => (stopped ? undefined : said())), stop };
  }

  /** Ends all that still runs. */
  async dispose(): Promise<void> {
    await Promise.all([...this.#children.keys()].map((c) => this.#stop(c)));
  }

  #start(args: string[]): { child: ChildProcess; ended: Promise<number | null> } {
    const child = spawn(process.execPath, [this.#starter, this.#cli, ...args, "--json"], {
      cwd: dirname(this.#cli),
      env: { ...process.env, ...this.#env(), ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    });
    // Not "close": that never comes when it is this side that lets go of the channel.
    const ended = Promise.all([once(child, "exit"), once(child.stdout!, "close"), once(child.stderr!, "close")])
      .then(([[code]]) => code as number | null)
      .finally(() => this.#children.delete(child));
    this.#children.set(child, ended);
    return { child, ended };
  }

  async #stop(child: ChildProcess): Promise<void> {
    if (child.connected) child.disconnect();
    const timer = setTimeout(() => child.kill("SIGKILL"), PATIENCE);
    await this.#children.get(child)?.catch(() => undefined);
    clearTimeout(timer);
  }
}

/** Why it ended without an answer: the error, when there is one, or the last it said. */
function lastWords(child: ChildProcess, told?: (line: string) => void): () => string {
  const lines: string[] = [];
  createInterface({ input: child.stderr! }).on("line", (line) => {
    lines.push(line);
    lines.splice(0, lines.length - 50);
    told?.(line);
  });
  return () => (lines.find((l) => /^\w*Error\b.*: /.test(l)) ?? lines.at(-1) ?? "").trim();
}

function answer<T>(out: string, said: string): T {
  let json: unknown;
  try {
    json = JSON.parse(out);
  } catch {
    throw new KitError(said || "The theme kit ended without an answer.");
  }
  const { error } = json as { error?: unknown };
  if (typeof error === "string") throw new KitError(error);
  return json as T;
}
