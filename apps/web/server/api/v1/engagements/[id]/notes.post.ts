// Write to the engagement journal: what was tested, ruled out or unreachable.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "write");
  const body = await readValid(event, agentNoteSchema);
  const { audit, ...result } = await logNote(me, param(event), body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
