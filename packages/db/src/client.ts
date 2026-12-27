import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";

declare global {
  // eslint-disable-next-line no-var
  var __flawtrailPrisma: PrismaClient | undefined;
}

function makeClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  // Explicit timeout: a dead Postgres should fail fast, not hang.
  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5000, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
  // Fifty screenshots at once wait for a connection each. Prisma gives up after two seconds.
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 15_000 } });
}

/**
 * For what a connection pooler such as PgBouncer can't pass on: listening to the other
 * servers, migrations and backups. The same as DATABASE_URL when there is none in between.
 */
export const directUrl = (): string => process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL || "";

/** Lazily created singleton (survives dev hot reloads). */
export function getPrisma(): PrismaClient {
  if (!globalThis.__flawtrailPrisma) globalThis.__flawtrailPrisma = makeClient();
  return globalThis.__flawtrailPrisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const client = getPrisma() as unknown as Record<string | symbol, unknown>;
    const v = client[prop];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(client) : v;
  },
});
