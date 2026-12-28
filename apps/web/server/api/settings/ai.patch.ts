import { z } from "zod";

const body = z.object({
  enabled: z.boolean().optional(),
  provider: z.enum(["anthropic", "openai", "azure"]).optional(),
  model: z.string().trim().max(120).optional(),
  baseUrl: z.union([z.literal(""), z.string().trim().url().max(300)]).optional(),
  /** A new key; "" removes the stored one; omit to keep it. */
  apiKey: z.string().trim().max(500).optional(),
  azureDeployment: z.string().trim().max(120).optional(),
  azureApiVersion: z.string().trim().max(40).optional(),
  sendContext: z.boolean().optional(),
  blockedLabels: z.array(z.string().max(40)).max(20).optional(),
  notice: z.string().max(500).optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  const b = await readValid(event, body);
  await orgSettings();
  const o = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "OrgSettings" WHERE id = 'org' FOR UPDATE`;
    const now = await tx.orgSettings.findUniqueOrThrow({ where: { id: "org" } });
    // The stored key was given for one service. It never goes to another, whoever changes the address.
    const moved = (b.provider ?? now.aiProvider) !== now.aiProvider || (b.baseUrl ?? now.aiBaseUrl) !== now.aiBaseUrl;
    const saved = await tx.orgSettings.update({
      where: { id: "org" },
      data: {
        aiEnabled: b.enabled,
        aiProvider: b.provider,
        aiModel: b.model,
        aiBaseUrl: b.baseUrl,
        aiApiKey: b.apiKey ? encryptSecret(b.apiKey) : b.apiKey === "" || moved ? "" : undefined,
        aiAzureDeployment: b.azureDeployment,
        aiAzureApiVersion: b.azureApiVersion,
        aiSendContext: b.sendContext,
        aiBlockedLabels: b.blockedLabels,
        aiNotice: b.notice,
      },
    });
    // Thrown in the transaction, so nothing of it is kept.
    if (saved.aiEnabled && !aiConfigured(saved)) throw createError({ statusCode: 409, statusMessage: moved && now.aiApiKey && !b.apiKey ? "You changed the provider, so enter its API key too." : "Add the provider's key (and endpoint) before turning the assistant on." });
    return saved;
  });
  await recordActivity(event, {
    actor: user.id,
    action: "updated_ai_settings",
    entityType: "settings",
    entityId: "ai",
    // Which settings changed, never their values.
    metadata: { changed: Object.keys(b).filter((k) => k !== "apiKey").concat(b.apiKey !== undefined ? ["apiKey"] : []), provider: o.aiProvider, enabled: o.aiEnabled },
  });
  return { ok: true };
});
