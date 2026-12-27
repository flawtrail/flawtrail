import type { Prisma } from "../generated/client";

/** Until the transaction ends, nobody else adds a record for this file or deletes it. */
export const holdPath = (db: Prisma.TransactionClient, path: string) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${path}))`;
