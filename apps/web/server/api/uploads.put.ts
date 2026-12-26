// A file from an agent, with the pass it got (utils/agent-uploads.ts).
export default defineEventHandler(async (event) => {
  const { agent, audit, ...result } = await receiveUpload(event);
  await recordActivity(event, { actor: agent, ...audit });
  return result;
});
