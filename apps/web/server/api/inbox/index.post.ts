import { PROOF_MAX, SEVERITIES } from "@flawtrail/core";
import { z } from "zod";

// Report a finding without knowing where it belongs. It waits in the shared
// inbox until someone gives it an engagement.
const body = z.object({
  title: z.string().trim().min(1, "Give it a title.").max(300),
  severity: z.enum(SEVERITIES).default("medium"),
  description: z.looseObject({ type: z.literal("doc") }).nullable().default(null),
  affected: z.array(z.string().trim().min(1).max(500)).max(500).default([]),
  /** What the reporter knows about where it belongs. */
  hint: z.string().trim().max(500).default(""),
  systemId: z.string().max(64).nullable().default(null),
  evidence: z.array(evidenceSchema).max(PROOF_MAX).default([]),
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!mayReport(user)) deny("Your role doesn't allow this. Ask an administrator.");
  const { systemId, description, evidence, ...b } = await readValid(event, body);
  const system = systemId ? await prisma.system.findFirst({ where: { AND: [{ id: systemId, archived: false }, systemScope(user)] }, select: { id: true } }) : null;
  if (systemId && !system) throw createError({ statusCode: 400, statusMessage: "That system doesn't exist." });
  await assertEvidence(user.id, evidence);
  await assertRoomInInbox(user.id);
  const item = await prisma.inboxItem.create({
    data: {
      ...b,
      description: (cleanNarrative({ description }).description as object | null) ?? undefined,
      systemId: system?.id ?? null,
      reporterId: user.id,
      evidence: { create: evidence.map((e, order) => ({ ...e, assetId: e.assetId ?? null, order })) },
    },
    select: { id: true },
  });
  await recordActivity(event, { actor: user, action: "reported_finding", entityType: "inbox", entityId: item.id, metadata: { title: b.title, severity: b.severity, ...(evidence.length ? { evidence: evidence.length } : {}) } });
  setResponseStatus(event, 201);
  return item;
});
