export default defineEventHandler(async (event) => agentSearchAssets(await requireApiToken(event, "inventory_read"), queryValid(event, agentAssetsQuery)));
