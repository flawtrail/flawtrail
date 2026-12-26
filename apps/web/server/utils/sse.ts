import type { H3Event } from "h3";

/** Proxies drop connections that stay silent while a model thinks. */
const KEEP_ALIVE_MS = 15_000;

/**
 * Answer with server-sent events. `run` sends them; its signal fires when the
 * browser goes away. What it throws is for `onError` to put into words.
 */
export function sendEvents(event: H3Event, run: (send: (type: string, data: unknown) => void, signal: AbortSignal) => Promise<void>, onError: (e: unknown) => string) {
  const gone = new AbortController();
  event.node.res.on("close", () => gone.abort());
  setResponseHeaders(event, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" });
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      const write = (text: string) => {
        if (!gone.signal.aborted) c.enqueue(encoder.encode(text));
      };
      const send = (type: string, data: unknown) => write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      const alive = setInterval(() => write(": waiting\n\n"), KEEP_ALIVE_MS);
      try {
        await run(send, gone.signal);
      } catch (e) {
        send("error", { message: onError(e) });
      } finally {
        clearInterval(alive);
        if (!gone.signal.aborted) c.close();
      }
    },
    cancel() {
      gone.abort();
    },
  });
  return sendStream(event, stream);
}
