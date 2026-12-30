import { z } from "zod";

// The sections of the report, as Markdown: utils/agent-report.ts. That it was fetched is in the audit log.
const query = z.object({ section: z.string().min(1).max(64).optional() });

export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "report");
  const { audit, ...result } = await agentReadReport(me, param(event), queryValid(event, query).section);
  await recordFetch(event, me, audit);
  return result;
});
