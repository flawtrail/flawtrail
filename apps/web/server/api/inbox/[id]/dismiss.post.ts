import { z } from "zod";

// Not a finding after all. Whoever reported it can read the reason, and can
// withdraw their own report in the same way.
const body = z.object({ reason: z.string().trim().max(2000).default(""), revision: seenRevision });

export default defineEventHandler(async (event) => {
  // Without the right to sort, requireInboxItem finds only their own.
  const { user, item } = await requireInboxItem(event, param(event));
  const { reason, revision } = await readValid(event, body);
  await decideInboxItem(prisma, item.id, revision, { state: "dismissed", decidedById: user.id, reason });
  await recordActivity(event, { actor: user, action: "dismissed_report", entityType: "inbox", entityId: item.id, metadata: { title: item.title, ...(item.reporterId === user.id ? { own: true } : {}) } });
  return { ok: true };
});
