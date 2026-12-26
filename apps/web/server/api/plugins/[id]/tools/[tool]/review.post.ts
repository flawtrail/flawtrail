import { z } from "zod";
import { readTool } from "../../../../../utils/plugins/requests";

// Somebody starts by hand what an agent would have to ask for. This only shows
// them the form; nothing happens until they send it.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  await throttle(event, `plugin-run:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  const { input } = await readValid(event, z.object({ input: z.record(z.string().max(40), z.json()).default({}) }));
  return readTool(event, user, param(event), param(event, "tool"), input);
});
