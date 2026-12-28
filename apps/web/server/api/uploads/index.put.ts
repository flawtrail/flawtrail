// The same address without a name, which is enough for a picture or a PDF.
export default defineEventHandler(async (event) => {
  const { agent, audit, ...result } = await receiveUpload(event);
  if (audit) await recordActivity(event, { actor: agent, ...audit });
  return result;
});
