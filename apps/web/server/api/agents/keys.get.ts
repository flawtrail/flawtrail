// The API keys that people made for themselves, for whoever manages agents.
export default defineEventHandler(async (event) => listOwnKeys({}, await requirePermission(event, "agents.manage")));
