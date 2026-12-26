import { timingSafeEqual, createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createInterface } from "node:readline";
import { toLine } from "@flawtrail/plugin-kit/protocol";
import type { RunRequest, Sandbox } from "@flawtrail/plugin-kit/sandbox";

// Runs plugins for the web app. The web app opens the connection, sends the
// code with its input, and answers what the plugin asks over the same
// connection. So this process holds no address of Flawtrail, no token for it and
// no data between runs, and it needs no network of its own.
//
// POST /run, one JSON object per line in both directions:
//   → { type: "run", run }               the first line
//   ← { type: "call", id, method, args } the plugin asks
//   → { type: "answer", id, json }       the web app answers
//   ← { type: "log", level, message }
//   ← { type: "end", outcome }           the last line

const MAX_WAITING = 50;
/** A 25 MB scan as a JSON string, inside a JSON string, with the code beside it. */
const MAX_LINE = 120 * 1024 * 1024;

export interface HostOptions {
  sandbox: Sandbox;
  /** What the web app has to send. Empty: anyone who can reach the port (development only). */
  token: string;
}

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

function refuse(res: ServerResponse, status: number, error: string) {
  res.writeHead(status, { "content-type": "application/json", connection: "close" });
  res.end(JSON.stringify({ error }));
}

async function run(req: IncomingMessage, res: ServerResponse, sandbox: Sandbox) {
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  /** Since the last line that ended, so one line can't grow for ever. */
  let received = 0;
  req.on("data", (chunk: Buffer) => {
    received = chunk.includes(10) ? 0 : received + chunk.length;
    if (received > MAX_LINE) req.destroy();
  });
  const lines = createInterface({ input: req, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const first = await lines.next();
  const start = first.done ? null : (JSON.parse(first.value) as { type?: string; run?: RunRequest });
  if (start?.type !== "run" || !start.run) return refuse(res, 400, "Start with a run.");

  res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
  // So the other side knows it was accepted before the plugin says anything.
  res.flushHeaders();
  const send = (o: object) => void (res.writable && res.write(toLine(o)));
  const waiting = new Map<number, (json: string) => void>();
  let next = 1;
  void (async () => {
    for (let l = await lines.next(); !l.done; l = await lines.next()) {
      const m = JSON.parse(l.value) as { type?: string; id?: number; json?: string };
      if (m.type !== "answer" || typeof m.id !== "number" || typeof m.json !== "string") continue;
      waiting.get(m.id)?.(m.json);
      waiting.delete(m.id);
    }
  })().catch(() => gone.abort());

  const outcome = await sandbox.run(start.run, {
    signal: gone.signal,
    log: (level, message) => send({ type: "log", level, message }),
    answer: (method, args) =>
      new Promise((resolve) => {
        const id = next++;
        waiting.set(id, resolve);
        send({ type: "call", id, method, args });
      }),
  });
  send({ type: "end", outcome });
  res.end();
}

export function createHost({ sandbox, token }: HostOptions): Server {
  return createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ok: true, waiting: sandbox.waiting }));
    }
    if (token && !same(req.headers.authorization ?? "", `Bearer ${token}`)) return refuse(res, 401, "The token isn't right.");
    if (req.method !== "POST" || req.url !== "/run") return refuse(res, 404, "There is nothing here.");
    // A web page can't send this type without asking first, and is never told yes.
    if (req.headers["content-type"] !== "application/x-ndjson") return refuse(res, 415, "Send application/x-ndjson.");
    if (sandbox.waiting >= MAX_WAITING) return refuse(res, 503, "Too many plugins are waiting to run.");
    run(req, res, sandbox).catch((e: Error) => {
      console.error("[plugin-host]", e.message);
      if (!res.headersSent) refuse(res, 400, "That wasn't understood.");
      else res.destroy();
    });
  });
}
