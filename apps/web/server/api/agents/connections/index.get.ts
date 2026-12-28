import { publicOrigin, everything } from "@flawtrail/db";

// Apps that people connected by signing in, and whether everybody may.
export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const [{ everybody }, items] = await Promise.all([connectionRules(), listConnections(everything, me)]);
  const origin = publicOrigin();
  return { everybody, address: origin && origin + MCP_PATH, items };
});
