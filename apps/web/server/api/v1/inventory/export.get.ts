export default defineEventHandler(async (event) => agentExportAssets(event, await requireApiToken(event, "inventory_read"), queryValid(event, agentExportQuery)));
