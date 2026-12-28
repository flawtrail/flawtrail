// A file from an agent, with the pass it got (utils/agent-uploads.ts). What comes
// after the address is what the file is called: curl puts it there by itself.
export default defineEventHandler(async (event) => {
  const { agent, audit, ...result } = await receiveUpload(event, getRouterParam(event, "name", { decode: true }));
  if (audit) await recordActivity(event, { actor: agent, ...audit });
  return result;
});
