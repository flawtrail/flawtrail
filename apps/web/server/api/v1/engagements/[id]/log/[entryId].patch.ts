// Finish an entry in the activity log.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  const { audit, ...result } = await agentFinishEntry(me, param(event), param(event, "entryId"), await readValid(event, agentLogPatchSchema));
  await recordActivity(event, { actor: me, ...audit });
  return result;
});
