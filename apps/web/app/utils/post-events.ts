/** With the reason where errorMessage() looks for it, as in an error of $fetch: it doesn't trust the text of just any error. */
const refused = (message: string, data: object = { statusMessage: message }) => Object.assign(new Error(message), { data });
/** Post JSON and read the answer's server-sent events. An "error" event is thrown. */
export async function* postEvents(url: string, body: unknown, signal: AbortSignal): AsyncGenerator<{ type: string; data: Record<string, unknown> }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => null)) as { statusMessage?: string } | null;
    const why = j?.statusMessage || "The assistant couldn't answer.";
    throw refused(why, j?.statusMessage ? j : undefined);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    for (let i = buffer.indexOf("\n\n"); i >= 0; i = buffer.indexOf("\n\n")) {
      const frame = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      const type = /^event: (.+)$/m.exec(frame)?.[1];
      const data = /^data: (.+)$/m.exec(frame)?.[1];
      if (!type || !data) continue;
      const parsed = JSON.parse(data) as Record<string, unknown>;
      if (type === "error") throw refused(String(parsed.message));
      yield { type, data: parsed };
    }
  }
}
