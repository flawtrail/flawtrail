import { NARRATIVE_KEYS } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({
  body: z.string().trim().min(1).max(10_000),
  visibility: z.enum(["internal", "shared"]).default("internal"),
  field: z.enum(["", ...NARRATIVE_KEYS]).default(""),
  quote: z.string().max(1000).default(""),
});

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canComment) deny("You can't comment on this finding.");
  const b = await readValid(event, body);
  // Owners only see shared threads, so that is the only kind they can start.
  const visibility = a.canSeeInternal ? b.visibility : "shared";
  if (visibility === "shared" && !a.finding.releasedAt) throw createError({ statusCode: 409, statusMessage: "You can share comments when the finding is released to the system owner." });
  const t = await prisma.commentThread.create({
    data: { engagementId: a.finding.engagementId, findingId: id, field: b.field, quote: b.quote, visibility, createdById: a.user.id, comments: { create: { authorId: a.user.id, body: b.body } } },
    select: { id: true, comments: { select: { id: true } } },
  });
  await recordActivity(event, { actor: a.user, action: "commented", entityType: "finding", entityId: id, engagementId: a.finding.engagementId, findingId: id, systemId: a.finding.systemId, metadata: { number: a.finding.number, title: a.finding.title, visibility, thread: t.id, comment: t.comments[0]!.id } });
  return { id: t.id };
});
