import { z } from "zod";
import { refuseRequest } from "../../../utils/plugins/requests";

// Somebody says no, and why. utils/plugins/requests.ts calls recordActivity().
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const { note } = await readValid(event, z.object({ note: z.string().trim().max(1000).default("") }));
  await refuseRequest(event, user, param(event), note);
  return { ok: true };
});
