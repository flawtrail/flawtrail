// Change a finding: one's own while it waits in triage, and in others what nobody has
// written yet. What exactly, and when: utils/agent-edit.ts.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings", "report");
  const body = await readValid(event, agentFindingUpdateSchema);
  const { audit, ...result } = await updateFinding(me, param(event), body);
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
