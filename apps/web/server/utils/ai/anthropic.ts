import Anthropic from "@anthropic-ai/sdk";
import { recordTokens } from "@flawtrail/telemetry";
import type { AiStreamInput } from "./types";

// Claude through the official SDK. Opus 5.5 by default; the organisation can
// pick another model, and point the base URL at a private gateway.

export const ANTHROPIC_DEFAULT_MODEL = "claude-opus-5-5";

export async function* streamAnthropic(input: AiStreamInput): AsyncGenerator<string> {
  const custom = !!input.baseUrl;
  const client = new Anthropic({
    // Always given, or the SDK would take what it finds in the environment itself.
    apiKey: input.apiKey,
    authToken: null,
    baseURL: input.baseUrl || "https://api.anthropic.com",
    maxRetries: 2,
    timeout: 120_000,
  });
  const code = input.depth === "code";
  const content = input.images?.length
    ? [
        ...input.images.flatMap((image) => [
          { type: "text" as const, text: `${image.label}:` },
          { type: "image" as const, source: { type: "base64" as const, media_type: image.mime, data: image.data } },
        ]),
        { type: "text" as const, text: input.user },
      ]
    : input.user;
  const stream = client.beta.messages.stream(
    {
      model: input.model || ANTHROPIC_DEFAULT_MODEL,
      max_tokens: code ? 64_000 : 16_000,
      // The code prompts are long and the same every time.
      system: code ? [{ type: "text", text: input.system, cache_control: { type: "ephemeral" } }] : input.system,
      messages: [{ role: "user", content }],
      // Writing help is interactive: keep thinking light for passages, a bit more for whole-document summaries and code.
      output_config: { effort: input.depth === "passage" ? "low" : "medium" },
      // A declined request is re-run on a fallback model inside the same call (not through private gateways, which may not support it).
      ...(custom ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    },
    { signal: input.signal },
  );
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
  }
  const final = await stream.finalMessage();
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = final.usage;
  recordTokens(
    { input: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0), output: output_tokens },
    { "gen_ai.operation.name": "chat", "gen_ai.provider.name": "anthropic", "gen_ai.request.model": input.model || ANTHROPIC_DEFAULT_MODEL },
  );
  if (final.stop_reason === "refusal") throw new AiRefusal();
  if (final.stop_reason === "max_tokens") throw new AiTruncated();
}

export class AiRefusal extends Error {
  constructor() {
    super("The assistant declined this request.");
  }
}
export class AiTruncated extends Error {
  constructor() {
    super("The answer was cut off because it was too long. Try with less text, or ask for less.");
  }
}

export function anthropicErrorMessage(e: unknown): string | null {
  if (e instanceof Anthropic.AuthenticationError) return "The AI provider rejected the API key. An administrator can update it in Settings.";
  if (e instanceof Anthropic.PermissionDeniedError) return "The API key doesn't have access to this model.";
  if (e instanceof Anthropic.NotFoundError) return "The configured model wasn't found. Check the model name in Settings.";
  if (e instanceof Anthropic.RateLimitError) return "The AI provider is rate limiting requests. Try again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach the AI provider.";
  if (e instanceof Anthropic.APIError) return `The AI provider returned an error (${e.status ?? "unknown"}).`;
  return null;
}
