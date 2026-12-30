import { importState } from "../../../utils/inventory/import";

/** How far the worker is with a large file, and what came of it. */
export default defineEventHandler(async (event) => importState(await requireInventory(event, "edit"), param(event)));
