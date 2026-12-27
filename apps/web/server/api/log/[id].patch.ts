export default defineEventHandler(async (event) => {
  const { entry, user } = await changeableEntry(event, param(event));
  await changeLogEntry(entry.id, entry.engagementId, user, await readValid(event, logFormSchema));
  await recordActivity(event, { actor: user, action: "changed_log", entityType: "engagement", entityId: entry.engagementId, engagementId: entry.engagementId, metadata: { entry: entry.id, ...(entry.authorId !== user.id && { of: entry.who }) } });
  return { ok: true };
});
