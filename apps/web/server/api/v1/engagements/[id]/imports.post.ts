// Import a scanner export sent as text: {fileName, content, tool?}.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "imports");
  const { audit, ...result } = await importForAgent(event, me, param(event), await readValid(event, agentImportSchema));
  if (audit) await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
