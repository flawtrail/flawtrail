import { z } from "zod";

// What this agent reported to the inbox, and what came of it.
const query = z.object({ state: z.enum(["waiting", "accepted", "dismissed"]).optional() });

export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return listReportsOf(me, queryValid(event, query).state);
});
