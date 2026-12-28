import { publicOrigin } from "@flawtrail/db";

// The apps I connected, and whether I may connect more.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [mayConnectApps, items] = await Promise.all([mayConnect(me), listConnections((c) => c.userId.eq(me.id), me)]);
  const origin = publicOrigin();
  return { mayConnect: mayConnectApps, address: origin && origin + MCP_PATH, items };
});
