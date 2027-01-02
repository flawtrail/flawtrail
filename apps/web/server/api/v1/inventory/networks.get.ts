export default defineEventHandler(async (event) => agentNetworks(await requireApiToken(event, "inventory_read"), queryValid(event, agentNetworksQuery)));
