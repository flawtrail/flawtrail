// What is in one piece of evidence: its text, a part at a time, or its picture.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return readEvidence(me, param(event), queryValid(event, agentEvidenceQuery));
});
