import { z } from "zod";

// The activity log, a page at a time, the newest first.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  return readLog(id, a, queryValid(event, logFilterQuery.extend({ after: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) })));
});
