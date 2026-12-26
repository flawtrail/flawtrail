import { z } from "zod";
import { FINDING_STATES } from "@flawtrail/core";

const query = z.object({ state: z.enum(FINDING_STATES).optional() });

export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  const q = queryValid(event, query);
  return agentListFindings(me, param(event), q.state);
});
