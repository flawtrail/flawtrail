import { z } from "zod";

// "Was this us?": what was going on around a moment.
const query = z.object({ at: z.iso.datetime({ offset: true }), minutes: z.coerce.number().int().min(1).max(24 * 60).default(15), address: z.string().trim().max(300).default("") });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  return logAround(id, a, queryValid(event, query));
});
