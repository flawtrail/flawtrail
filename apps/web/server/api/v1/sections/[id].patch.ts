// Write a section of the report, or add to the end of it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "report");
  const { audit, ...result } = await writeSection(me, param(event), await readValid(event, agentSectionSchema));
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
