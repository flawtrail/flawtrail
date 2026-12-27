import { cancelRequest } from "../../../../utils/plugins/requests";

// This agent takes back what it asked people for. utils/plugins/requests.ts
// calls recordActivity().
export default defineEventHandler(async (event) => {
  const me = await requireApiToken(event, "findings");
  const { reason } = await readValid(event, agentCancelSchema);
  return cancelRequest(event, me, param(event), reason);
});
