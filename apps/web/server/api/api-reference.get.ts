import { toolName } from "@flawtrail/plugin-kit";
import { activePlugins } from "../utils/plugins/active";

export default defineEventHandler(async (event) => {
  await requirePermission(event, "agents.manage");
  const added = (await activePlugins()).filter((p) => p.agentTools).flatMap(({ id, package: { manifest } }) => manifest.tools.map((t) => ({ name: toolName(id, t.id), title: t.title, description: `${t.description} From the plugin ${manifest.name}.` })));
  return { endpoints: API_ENDPOINTS, scopes: API_SCOPES, needs: TOKEN_NEEDS, errors: API_ERRORS, tools: [...API_TOOLS, ...added] };
});
