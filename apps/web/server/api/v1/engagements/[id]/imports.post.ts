// Import a scanner export sent as text: {fileName, content, tool?}.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  await throttle(event, `import:${me.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const body = await readValid(event, agentImportSchema);
  const { audit, ...result } = await agentImport(me, param(event), body).catch(importHttpError);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
