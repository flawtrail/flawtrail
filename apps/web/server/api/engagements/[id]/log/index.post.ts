export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { ids } = await addToLog(id, a.user, [await readValid(event, logFormSchema)]);
  await recordActivity(event, { actor: a.user, action: "logged_activity", entityType: "engagement", entityId: id, engagementId: id, metadata: { entries: 1 } });
  return { id: ids[0]! };
});
