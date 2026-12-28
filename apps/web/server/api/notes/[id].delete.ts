export default defineEventHandler(async (event) => {
  const id = param(event);
  const n = await prisma.engagementNote.findUnique({ where: { id }, include: { import: { select: { id: true, stats: true } } } });
  if (!n) notFound("That note");
  const a = await requireEngagement(event, n.engagementId, "full", "That note");
  if (a.engagement.lock) deny(lockWords(a.engagement.lock)!);
  // An import that added and changed nothing says nothing about the test.
  const empty = n.import && broughtNothing(n.import.stats) ? n.import.id : null;
  if (!a.canManage && !(empty && a.canWrite)) {
    if (n.kind === "import" || n.kind === "agent_log") deny("Agent logs and import records stay in the journal.");
    if (n.authorId !== a.user.id) deny("You can only delete your own notes.");
  }
  await prisma.$transaction([prisma.engagementNote.delete({ where: { id } }), ...(empty ? [prisma.importBatch.delete({ where: { id: empty } })] : [])]);
  await recordActivity(event, { actor: a.user, action: "deleted_note", entityType: "engagement", entityId: n.engagementId, engagementId: n.engagementId, metadata: { kind: n.kind } });
  return { ok: true };
});
