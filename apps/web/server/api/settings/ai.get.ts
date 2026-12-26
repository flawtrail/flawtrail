import { parseThemeTokens } from "@flawtrail/core";

// AI settings. The key is never sent back, only whether one is set.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const o = await orgSettings();
  // Every classification label any theme defines, for the "never send" list.
  const themes = await prisma.theme.findMany({ where: { archived: false }, select: { draft: true, latestVersion: { select: { tokens: true } } } });
  const labels = new Map<string, string>();
  for (const t of themes) for (const l of parseThemeTokens(t.latestVersion?.tokens ?? t.draft).labels) if (!labels.has(l.key)) labels.set(l.key, l.name);
  return {
    enabled: o.aiEnabled,
    provider: o.aiProvider as "anthropic" | "openai" | "azure",
    model: o.aiModel,
    baseUrl: o.aiBaseUrl,
    keySet: !!o.aiApiKey,
    keyHint: maskSecret(o.aiApiKey),
    keyFromEnv: !o.aiApiKey && !!aiPlace(o).environmentKey,
    azureDeployment: o.aiAzureDeployment,
    azureApiVersion: o.aiAzureApiVersion,
    sendContext: o.aiSendContext,
    blockedLabels: o.aiBlockedLabels,
    notice: o.aiNotice,
    configured: aiConfigured(o),
    labels: [...labels].map(([key, name]) => ({ key, name })),
  };
});
