import type { Row } from "@flawtrail/db";
import { errorType, record } from "@flawtrail/telemetry";
import { ANTHROPIC_DEFAULT_MODEL, streamAnthropic, anthropicErrorMessage } from "./anthropic";
import { streamOpenAiCompatible } from "./openai-compatible";
import type { AiImage, AiStreamInput } from "./types";

type Request = { system: string; user: string; images?: AiImage[]; depth: AiStreamInput["depth"]; signal: AbortSignal };

/** Resolve provider settings (database first, then environment) and stream text. */
export const aiStream = (org: Row<"OrgSettings">, req: Request): AsyncGenerator<string> => measured(org, open(org, req));

async function* measured(org: Row<"OrgSettings">, answer: AsyncGenerator<string>): AsyncGenerator<string> {
  const started = performance.now();
  let failed: unknown;
  try {
    yield* answer;
  } catch (e) {
    failed = e;
    throw e;
  } finally {
    record("gen_ai.client.operation.duration", (performance.now() - started) / 1000, {
      "gen_ai.operation.name": "chat",
      "gen_ai.provider.name": org.aiProvider === "azure" ? "azure.ai.openai" : org.aiProvider,
      "gen_ai.request.model": org.aiModel || (org.aiProvider === "anthropic" ? ANTHROPIC_DEFAULT_MODEL : "default"),
      ...(failed ? { "error.type": errorType(failed) } : {}),
    });
  }
}

function open(org: Row<"OrgSettings">, req: Request): AsyncGenerator<string> {
  const { address, environmentKey } = aiPlace(org);
  const to = { ...req, model: org.aiModel, apiKey: org.aiApiKey ? decryptSecret(org.aiApiKey) : environmentKey, baseUrl: address };
  switch (org.aiProvider) {
    case "anthropic":
      return streamAnthropic(to);
    case "openai":
      return streamOpenAiCompatible(to, "openai");
    case "azure":
      return streamOpenAiCompatible({ ...to, deployment: org.aiAzureDeployment || process.env.AZURE_OPENAI_DEPLOYMENT || "", apiVersion: org.aiAzureApiVersion }, "azure");
    default:
      throw new Error("No AI provider is configured.");
  }
}

export function aiErrorMessage(e: unknown): string {
  return anthropicErrorMessage(e) ?? (e instanceof Error && e.message ? e.message : "The assistant couldn't answer.");
}
