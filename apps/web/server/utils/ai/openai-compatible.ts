import type { AiStreamInput } from "./types";

// OpenAI, Azure OpenAI and OpenAI-compatible private deployments (vLLM,
// Ollama, LiteLLM …) over their chat-completions streaming API.

/** Characters of an answer without a line break. A provider sends a few words at a time. */
const MAX_LINE = 1_000_000;

export async function* streamOpenAiCompatible(input: AiStreamInput, kind: "openai" | "azure"): AsyncGenerator<string> {
  let url: string;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (kind === "azure") {
    const base = input.baseUrl.replace(/\/+$/, "");
    url = `${base}/openai/deployments/${encodeURIComponent(input.deployment ?? "")}/chat/completions?api-version=${encodeURIComponent(input.apiVersion || "2024-10-21")}`;
    headers["api-key"] = input.apiKey;
  } else {
    url = `${(input.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "")}/chat/completions`;
    if (input.apiKey) headers.authorization = `Bearer ${input.apiKey}`;
  }
  const content = input.images?.length
    ? [
        ...input.images.flatMap((image) => [
          { type: "text", text: `${image.label}:` },
          { type: "image_url", image_url: { url: `data:${image.mime};base64,${image.data}` } },
        ]),
        { type: "text", text: input.user },
      ]
    : input.user;
  const res = await fetch(url, {
    method: "POST",
    headers,
    signal: input.signal,
    // Another address wasn't chosen by an administrator, and would get the key and the text.
    redirect: "error",
    body: JSON.stringify({
      ...(kind === "openai" ? { model: input.model || "gpt-4.1-mini" } : {}),
      stream: true,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content },
      ],
    }),
  });
  if (!res.ok || !res.body) {
    const status = res.status;
    throw new Error(
      status === 401 || status === 403
        ? "The AI provider rejected the API key. An administrator can update it in Settings."
        : status === 404
          ? "The configured model or deployment wasn't found. Check it in Settings."
          : status === 429
            ? "The AI provider is rate limiting requests. Try again in a minute."
            : `The AI provider returned an error (${status}).`,
    );
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let finish: string | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    if (buffer.length > MAX_LINE) throw new Error("The AI provider sent something that isn't an answer.");
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const json = JSON.parse(data) as { choices?: { delta?: { content?: string }; finish_reason?: string | null }[] };
        const choice = json.choices?.[0];
        if (choice?.delta?.content) yield choice.delta.content;
        if (choice?.finish_reason) finish = choice.finish_reason;
      } catch {
        /* keep-alive or partial line */
      }
    }
  }
  if (finish === "content_filter") throw new Error("The provider's content filter blocked this request.");
  if (finish === "length") throw new Error("The answer was cut off because it was too long. Try with less text, or ask for less.");
}
