// One finding with its text as Markdown, for a tool that shows it or adds to it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return agentReadFinding(me, param(event));
});
