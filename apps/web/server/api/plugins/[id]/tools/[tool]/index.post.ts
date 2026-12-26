import { z } from "zod";
import { runTool } from "../../../../../utils/plugins/requests";

// Somebody sends what they filled in. utils/plugins/requests.ts calls recordActivity().
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  await throttle(event, `plugin-run:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  const { input } = await readValid(event, z.object({ input: z.record(z.string().max(40), z.json()) }));
  return runTool(event, user, param(event), param(event, "tool"), input);
});
