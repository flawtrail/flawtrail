import { everything } from "@flawtrail/db";

// The API keys that people made for themselves, for whoever manages agents.
export default defineEventHandler(async (event) => listOwnKeys(everything, await requirePermission(event, "agents.manage")));
