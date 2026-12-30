import { stopBulk } from "../../../../utils/inventory/targets";

/** Stops it. What was changed already stays changed. */
export default defineEventHandler(async (event) => stopBulk(await requireInventory(event), param(event)));
