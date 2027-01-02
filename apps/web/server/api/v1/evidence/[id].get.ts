// What is in one piece of evidence: its text, a part at a time, or its picture. It is in the audit log.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  const { audit, ...result } = await readEvidence(me, param(event), queryValid(event, agentEvidenceQuery));
  await recordFetch(event, me, audit);
  return result;
});
