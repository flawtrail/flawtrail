import { readRequest } from "../../../utils/plugins/requests";

// All of one request, with what the plugin says about it.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  await throttle(event, `plugin-run:${user.id}`, { limit: 240, windowMs: 60_000, lockMs: 30_000 });
  return readRequest(event, user, param(event));
});
