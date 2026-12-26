import { z } from "zod";

// The owner side of a released finding: who fixes it, the ticket, and its
// status between open and in progress. Retests, risk acceptance and false
// positives have their own routes (they carry more than a status).
const body = z.object({
  status: z.enum(["open", "in_progress"]).optional(),
  fixAssigneeId: z.string().max(64).nullable().optional(),
  ticket: z.string().trim().max(300).optional(),
  note: z.string().trim().max(4000).optional(),
});

export default defineEventHandler(async (event) => {
  const a = await requireFinding(event, param(event));
  if (!a.canRemediate) deny("Only the system's owners can change this.");
  const { fixAssigneeId, ...b } = await readValid(event, body);
  const fixer = fixAssigneeId && (await prisma.user.findFirst({ where: { AND: [{ id: fixAssigneeId, isActive: true, kind: "human" }, peopleNear(a.user), peopleFor(a.engagement.engagement.customerId)] }, select: { id: true, name: true } }));
  if (fixAssigneeId && !fixer) throw createError({ statusCode: 400, statusMessage: "Choose an active person to fix it." });
  const audits = await changeRemediation(a.finding, { ...b, fixer: fixAssigneeId === undefined ? undefined : fixer || null }, a.user.id);
  for (const audit of audits) await recordActivity(event, { actor: a.user, ...audit });
  return { ok: true };
});
