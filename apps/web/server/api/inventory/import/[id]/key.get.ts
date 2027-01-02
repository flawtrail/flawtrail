import { IMPORT_JOB, type ImportJob } from "@flawtrail/db/inventory";

/** The worker asks before it reads a file that a program sent: whether its key still works, and still adds to that inventory. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  if (verifyToken(/^Bearer (\S+)$/.exec(getHeader(event, "authorization") ?? "")?.[1] ?? null) !== `inventory-import:${id}`) throw createError({ statusCode: 401, statusMessage: "Only the worker can do this." }); // stays English: the worker reads it
  const job = await db.Job.where({ id, type: IMPORT_JOB, status: "running" }).select("payload").first();
  if (!job) throw sayError(404, "missing.job"); // stays English: the worker reads it
  const { tokenId, customerId } = job.payload as unknown as ImportJob;
  return { ok: await mayStillAdd(tokenId ?? "", customerId) };
});
