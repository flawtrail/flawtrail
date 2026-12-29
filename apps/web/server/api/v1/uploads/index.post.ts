// How to send a file: to attach as evidence, or a picture or font for a theme.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings", "themes");
  const { for: use } = await readValid(event, agentUploadSchema);
  return uploadPassFor(me, use);
});
