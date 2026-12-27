// The agent API as an OpenAPI document: for administrators in the browser and
// for the agents themselves, with their token.
export default defineEventHandler(async (event) => {
  if (getHeader(event, "authorization")) await requireApiToken(event, "read");
  else await requirePermission(event, "agents.manage");
  const { appName, origin } = useRuntimeConfig(event).public;
  return openApiDocument(appName, origin);
});
