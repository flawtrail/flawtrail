import { z } from "zod";

// Engagements this agent is a member of (open ones unless ?includeClosed=true).
const query = z.object({ includeClosed: z.enum(["true", "false"]).optional() });

export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  const q = queryValid(event, query);
  return listEngagementsFor(me, q.includeClosed === "true");
});
