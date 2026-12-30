import { bulkState } from "../../../../utils/inventory/targets";

/** How far the worker is with a change to many assets. Only for whoever asked for it. */
export default defineEventHandler(async (event) => bulkState(await requireInventory(event), param(event)));
