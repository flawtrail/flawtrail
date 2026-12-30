import { z } from "zod";

/** Reads a scanner's file into the asset inventory. The file is the body of the request, and what is said about it is in the address. */
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "inventory");
  const { name, ...about } = queryValid(event, agentFileQuery.extend({ name: z.string().trim().min(1).max(300) }));
  const { audit, ...result } = await receiveInventoryFile(event, me, name, about);
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
