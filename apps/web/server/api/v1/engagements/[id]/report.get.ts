import { z } from "zod";

// The sections of the report, as Markdown: utils/agent-report.ts.
const query = z.object({ section: z.string().min(1).max(64).optional() });

export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "report");
  return agentReadReport(me, param(event), queryValid(event, query).section);
});
