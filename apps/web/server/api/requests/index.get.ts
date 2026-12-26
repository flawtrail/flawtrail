import { z } from "zod";
import { listRequests } from "../../utils/plugins/requests";

// What agents want a plugin to do that this person can say yes or no to.
const id = z.string().min(1).max(64).optional();
const query = z.object({ finding: id, engagement: id, decided: z.enum(["1"]).optional() });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const { decided, ...at } = queryValid(event, query);
  return listRequests(user, { ...at, decided: !!decided });
});
