import { existsSync } from "node:fs";
import { resolve } from "node:path";

// The tests that need PostgreSQL get a database of their own, next to the one in
// DATABASE_URL and named after it: flawtrail → flawtrail_test. They never open the one
// people work in. Without DATABASE_URL, here or in .env, they are skipped.

const ENV = resolve(import.meta.dirname, "../../../.env");

export default () => testDatabase("_test");

/** Each suite that runs by itself needs a suffix of its own. */
export async function testDatabase(suffix: `_${string}`) {
  delete process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL && existsSync(ENV)) process.loadEnvFile(ENV);
  if (!process.env.DATABASE_URL) return;

  const url = new URL(process.env.DATABASE_URL);
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/^\w+$/.test(name)) throw new Error("The name of the database in DATABASE_URL has to be letters, digits and underscores for the tests.");
  if (!name.endsWith(suffix)) {
    const { getPrisma } = await import("@flawtrail/db");
    const prisma = getPrisma();
    const there = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${name + suffix}`;
    if (!there.length) await prisma.$executeRawUnsafe(`CREATE DATABASE "${name}${suffix}"`);
    await prisma.$disconnect();
    // Made for the other database. The next one who asks gets one for this.
    globalThis.__flawtrailPrisma = undefined;
    url.pathname = `/${name}${suffix}`;
  }
  // What the tests, and everything they start, see from here on.
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL = url.href;
  process.env.DATABASE_DIRECT_URL = "";
  const { migrate } = await import("../../../packages/db/src/setup/migrate");
  await migrate();
}
