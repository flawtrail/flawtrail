import { z } from "zod";
import { approveRequest } from "../../../utils/plugins/requests";

// Somebody says yes: the plugin does it now, with what they had in front of
// them. utils/plugins/requests.ts calls recordActivity().
const body = z.object({ version: z.iso.datetime(), input: z.record(z.string().max(40), z.json()) });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  await throttle(event, `plugin-run:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  const { version, input } = await readValid(event, body);
  return approveRequest(event, user, param(event), version, input);
});
