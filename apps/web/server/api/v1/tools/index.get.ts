import { describeTool, toolsFor } from "../../../utils/plugins/tools";

// The tools plugins add for this agent.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return (await toolsFor(me)).map(describeTool);
});
