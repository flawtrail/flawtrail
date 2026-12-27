import { REQUEST_STATES } from "@flawtrail/plugin-kit";
import { z } from "zod";
import { requestsOf } from "../../../utils/plugins/requests";

// What this agent asked people for, and what came of it.
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "read");
  return requestsOf(me, queryValid(event, z.object({ state: z.enum(REQUEST_STATES).optional() })).state);
});
