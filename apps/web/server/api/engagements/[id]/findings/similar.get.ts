import { z } from "zod";

// The same problem in earlier engagements, while somebody types the title of a new finding.
const query = z.object({ title: z.string().trim().min(3).max(300), systemId: z.string().max(64).optional() });

export default defineEventHandler(async (event) => {
  const a = await requireEngagement(event, param(event), "write");
  const { title, systemId } = queryValid(event, query);
  return { items: await similarFindings(a.user, a.engagement, { title, cwe: "", systemId: systemId ?? null }) };
});
