// Back to the inbox: dismissed by mistake, or its finding was deleted.
export default defineEventHandler(async (event) => {
  const { user, item } = await requireInboxItem(event, param(event));
  assertMayRestore(user, item);
  const { count } = await prisma.inboxItem.updateMany({ where: { id: item.id, state: item.state, findingId: null }, data: { state: "waiting", decidedById: null, decidedAt: null, reason: "" } });
  if (!count) throw createError({ statusCode: 409, statusMessage: "Somebody else just changed this report. Reload the inbox." });
  await recordActivity(event, { actor: user, action: "restored_report", entityType: "inbox", entityId: item.id, metadata: { title: item.title } });
  return { ok: true };
});
