import { enriched, requireScope } from "../../../../utils/inventory/scope";

/** What the team took over from the inventory about the targets in scope, and what changed there since. */
export default defineEventHandler(async (event) => enriched(await requireScope(event, param(event))));
