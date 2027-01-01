import { apiUpload } from "../../../../../utils/agent-inventory-schemas";

export default defineEventHandler(async event => {
  const agent = await requireApiToken(event, "inventory");
  return agentSaveApi(event, agent, { ...await readValid(event, apiUpload), asset: param(event) });
});
