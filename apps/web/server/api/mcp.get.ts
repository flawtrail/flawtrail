// The MCP endpoint is stateless and answers over POST only (no server-sent
// event stream), as the Streamable HTTP transport allows.
export default defineEventHandler((event) => {
  setResponseHeader(event, "Allow", "POST");
  setResponseStatus(event, 405);
  return { error: "Use POST for MCP requests." };
});
