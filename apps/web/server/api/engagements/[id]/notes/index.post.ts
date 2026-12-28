import { z } from "zod";

// A note in the journal, or a lead: something that is still worth a look.
const body = z.object({ kind: z.enum(["note", "lead"]).default("note"), body: z.string().trim().min(1).max(20_000), findingId: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  if (b.kind === "lead") {
    const { lead, audit } = await addLead(a.user, id, b.body);
    await recordActivity(event, { actor: a.user, ...audit });
    return { id: lead.id };
  }
  const findingId = await findingOfNote(id, b.findingId);
  const n = await prisma.engagementNote.create({ data: { engagementId: id, authorId: a.user.id, kind: "note", body: b.body, findingId } });
  await recordActivity(event, { actor: a.user, action: "added_note", entityType: "engagement", entityId: id, engagementId: id, findingId, metadata: { chars: b.body.length } });
  return { id: n.id };
});
