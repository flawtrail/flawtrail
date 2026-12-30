export default defineEventHandler(async (event) => agentAssetById(await requireApiToken(event, "inventory_read"), param(event)));
