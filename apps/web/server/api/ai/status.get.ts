import { aiConfigured } from "../../utils/ai-config";

// Whether the assistant is available, and the notice shown beside it.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  const enabled = !!org?.aiEnabled && aiConfigured(org) && can(user, "ai.use");
  return {
    enabled,
    blockedLabels: org?.aiBlockedLabels ?? [],
    sendsContext: org?.aiSendContext ?? false,
    notice: org?.aiNotice ?? "",
    provider: enabled ? org!.aiProvider : null,
  };
});
