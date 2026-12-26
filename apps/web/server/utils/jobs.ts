import type { Prisma } from "@flawtrail/db";

// The Postgres job queue the worker (apps/worker) consumes with
// SELECT … FOR UPDATE SKIP LOCKED.
export async function enqueueJob(type: "pdf" | "docx", payload: Record<string, unknown>, userId: string | null, db: Prisma.TransactionClient = prisma) {
  return db.job.create({ data: { type, payload: payload as object, createdById: userId } });
}
