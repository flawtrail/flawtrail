// Add a section to the report.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "report");
  const { audit, ...result } = await addSection(me, param(event), await readValid(event, agentNewSectionSchema));
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
