export default defineEventHandler(async (event) => {
  const id = param(event);
  const n = await prisma.engagementNote.findUnique({ where: { id } });
  if (!n) notFound("That note");
  const a = await requireEngagement(event, n.engagementId, "full", "That note");
  if (a.engagement.lock) deny(lockWords(a.engagement.lock)!);
  if (n.authorId !== a.user.id && !a.canManage) deny("You can only delete your own notes.");
  if (n.kind !== "note" && !a.canManage) deny("Agent logs and import records stay in the journal.");
  await prisma.engagementNote.delete({ where: { id } });
  await recordActivity(event, { actor: a.user, action: "deleted_note", entityType: "engagement", entityId: n.engagementId, engagementId: n.engagementId, metadata: { kind: n.kind } });
  return { ok: true };
});
