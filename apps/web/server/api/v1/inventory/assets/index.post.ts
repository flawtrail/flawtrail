import { z } from "zod";

const query = z.object({ preview: z.stringbool().default(false) });

/** Takes in what a scanner, a script or an agent found: new assets, and what is new about known ones. */
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "inventory");
  const { audit, ...result } = await receiveAssets(event, me, await readValid(event, agentInventoryReport), queryValid(event, query));
  if (audit) await recordActivity(event, { actor: me, ...audit });
  return result;
});
