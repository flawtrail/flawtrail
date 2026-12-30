export default defineEventHandler(async (event) => agentInventoryRun(await requireApiToken(event, "inventory"), param(event)));
