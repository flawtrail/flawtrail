import { nextPart } from "../../../../utils/inventory/targets";

/** The worker asks for the next part of a change to many assets (apps/worker/src/inventory-bulk.ts). */
export default defineEventHandler(async (event) => {
  const id = param(event);
  if (verifyToken(/^Bearer (\S+)$/.exec(getHeader(event, "authorization") ?? "")?.[1] ?? null) !== `inventory-bulk:${id}`) throw createError({ statusCode: 401, statusMessage: "Only the worker can do this." }); // stays English: the worker reads it
  return nextPart(id);
});
