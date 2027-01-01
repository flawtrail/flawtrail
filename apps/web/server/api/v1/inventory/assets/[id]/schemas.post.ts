import { apiUpload } from "../../../../../utils/agent-inventory-schemas";

export default defineEventHandler(async event => {
  const agent = await requireApiToken(event, "inventory");
  const { audit, ...result } = await agentSaveApi(event, agent, { ...await readValid(event, apiUpload), asset: param(event) });
  if (audit) await recordActivity(event, audit);
  return result;
});
