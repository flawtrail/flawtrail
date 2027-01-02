export default defineEventHandler(async (event) => ({ screenshots: await agentAssetPictures(await requireApiToken(event, "inventory_read"), param(event)) }));
