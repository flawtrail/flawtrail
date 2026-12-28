import type { OrgSettings } from "@flawtrail/db";

/** The settings of an assistant that is switched on and set up. */
export async function requireAi(): Promise<OrgSettings> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (!org?.aiEnabled || !aiConfigured(org)) throw createError({ statusCode: 409, statusMessage: "The AI assistant isn't set up. An administrator can turn it on in Settings." });
  return org;
}

/** Refuse engagements that are kept away from AI: themselves, or by their classification. */
/** Whether AI is turned off for an engagement, or for all with its classification. */
export const aiTurnedOff = (org: Pick<OrgSettings, "aiBlockedLabels">, e: { aiExcluded: boolean; label: string }): boolean => e.aiExcluded || (!!e.label && org.aiBlockedLabels.includes(e.label));

export function assertAiMayRead(org: Pick<OrgSettings, "aiBlockedLabels">, engagement: { aiExcluded: boolean; label: string }): void {
  if (engagement.aiExcluded) throw createError({ statusCode: 403, statusMessage: "AI is turned off for this engagement." });
  if (engagement.label && org.aiBlockedLabels.includes(engagement.label)) throw createError({ statusCode: 403, statusMessage: `Engagements classified ${engagement.label} can't be sent to the AI provider.` });
}

const IN_ENVIRONMENT = {
  anthropic: { key: "ANTHROPIC_API_KEY", address: "ANTHROPIC_BASE_URL" },
  openai: { key: "OPENAI_API_KEY", address: "OPENAI_BASE_URL" },
  azure: { key: "AZURE_OPENAI_API_KEY", address: "AZURE_OPENAI_ENDPOINT" },
} as const;

type Service = Pick<OrgSettings, "aiProvider" | "aiApiKey" | "aiBaseUrl" | "aiAzureDeployment">;

/**
 * Where the assistant is, and the key from the environment if it is for there.
 * Such a key goes only to the address beside it in the environment, or to the
 * provider itself. Otherwise whoever may change Settings could have it sent to
 * a server of their own.
 */
export function aiPlace(org: Pick<Service, "aiProvider" | "aiBaseUrl">): { address: string; environmentKey: string } {
  const names = IN_ENVIRONMENT[org.aiProvider as keyof typeof IN_ENVIRONMENT];
  const plain = (url: string | undefined) => (url ?? "").trim().replace(/\/+$/, "");
  const theirs = plain(names && process.env[names.address]);
  const address = plain(org.aiBaseUrl) || theirs;
  return { address, environmentKey: (names && address === theirs && process.env[names.key]) || "" };
}

/** Whether an AI provider has the credentials it needs (database or environment). */
export function aiConfigured(org: Service | null): boolean {
  if (!org) return false;
  const { address, environmentKey } = aiPlace(org);
  const hasKey = !!org.aiApiKey || !!environmentKey;
  switch (org.aiProvider) {
    case "anthropic":
      return hasKey;
    case "openai":
      return hasKey || !!address;
    case "azure":
      return hasKey && !!address && (!!org.aiAzureDeployment || !!process.env.AZURE_OPENAI_DEPLOYMENT);
    default:
      return false;
  }
}
