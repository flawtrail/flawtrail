// Say something about a finding that only the team reads. Never shared with
// the system owners: people do that.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const body = await readValid(event, agentCommentSchema);
  const { audit, ...result } = await addComment(me, param(event), body);
  await recordActivity(event, { actor: me, ...audit });
  setResponseStatus(event, 201);
  return result;
});
