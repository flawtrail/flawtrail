import { createHash } from "node:crypto";
import type { Prisma } from "@flawtrail/db";
import type { H3Event } from "h3";

// Limits per window, counted in the database: with several web servers a guess counts
// the same whichever of them it reaches. One statement counts and decides, so guesses
// that come at the same moment can't get past it together.
//
// Without the database nothing gets through. Everything that is limited needs the
// database anyway, and a limit that disappears when it is under pressure is none.

// The dev server allows ten times as many attempts, so repeated end-to-end
// runs don't lock the seeded accounts out. So does an app that was built for
// the browser tests. That is decided while it is built (nuxt.config.ts): nothing
// that is set when a finished app starts changes its limits.
const DEV_FACTOR = import.meta.dev || process.env.FLAWTRAIL_TEST_BUILD === "1" ? 10 : 1;
const SWEEP_MS = 60_000;
let lastSweep = 0;

export interface RateLimit {
  limit: number;
  windowMs: number;
  lockMs: number;
}

/** What is counted can hold an address or an email. Only its hash is stored. */
const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

function sweep() {
  if (Date.now() - lastSweep < SWEEP_MS) return;
  lastSweep = Date.now();
  prisma.$executeRaw`DELETE FROM "Counter" WHERE "until" < now() AT TIME ZONE 'utc' AND coalesce("lockedUntil" < now() AT TIME ZONE 'utc', true)`.catch((e) => console.error("[limits] could not tidy up", e));
}

/** Counts an attempt. Returns how to take it back, where only the failed ones should count. */
export async function throttleKey(key: string, o: RateLimit): Promise<() => Promise<void>> {
  sweep();
  const id = hashOf(key);
  const limit = o.limit * DEV_FACTOR;
  // No row comes back while it is locked, and an attempt then doesn't count.
  const [now] = await prisma.$queryRaw<{ until: Date; locked: boolean }[]>`
    INSERT INTO "Counter" AS c ("key", "count", "until")
    VALUES (${id}, 1, now() AT TIME ZONE 'utc' + ${o.windowMs}::int * interval '1 millisecond')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN c."until" < now() AT TIME ZONE 'utc' THEN 1 ELSE c."count" + 1 END,
      "until" = CASE WHEN c."until" < now() AT TIME ZONE 'utc' THEN excluded."until" ELSE c."until" END,
      "lockedUntil" = CASE WHEN c."until" >= now() AT TIME ZONE 'utc' AND c."count" >= ${limit}::int THEN now() AT TIME ZONE 'utc' + ${o.lockMs}::int * interval '1 millisecond' END
    WHERE c."lockedUntil" IS NULL OR c."lockedUntil" <= now() AT TIME ZONE 'utc'
    RETURNING "until", "lockedUntil" IS NOT NULL AS "locked"`;
  if (!now || now.locked) throw sayError(429, "tooManyAttempts");
  return async () => {
    // Only in the window it was counted in. When it fails the attempt stays counted, which is the safe side.
    await prisma.counter.updateMany({ where: { key: id, until: now.until, count: { gt: 0 } }, data: { count: { decrement: 1 } } }).catch((e) => console.error("[limits] could not take an attempt back", e));
  };
}

/** Counts for the address a request comes from, and says how long to wait when it is too much. */
export async function throttle(event: H3Event, key: string, o: RateLimit): Promise<() => Promise<void>> {
  const counted = `${key}:${countedAddress(clientIp(event))}`;
  try {
    return await throttleKey(counted, o);
  } catch (e) {
    const until = (e as { statusCode?: number }).statusCode === 429 && (await prisma.counter.findUnique({ where: { key: hashOf(counted) }, select: { lockedUntil: true } }))?.lockedUntil;
    if (until) setResponseHeader(event, "Retry-After", Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000)));
    throw e;
  }
}

export async function resetThrottle(key: string): Promise<void> {
  await prisma.counter.deleteMany({ where: { key: hashOf(key) } });
}

/** True for the first one to ask, and for nobody else until the time is over. */
export async function onceIn(db: Prisma.TransactionClient, key: string, ms: number): Promise<boolean> {
  const rows = await db.$queryRaw<unknown[]>`
    INSERT INTO "Counter" AS c ("key", "count", "until")
    VALUES (${hashOf(key)}, 1, now() AT TIME ZONE 'utc' + ${ms}::int * interval '1 millisecond')
    ON CONFLICT ("key") DO UPDATE SET "until" = excluded."until" WHERE c."until" < now() AT TIME ZONE 'utc'
    RETURNING "key"`;
  return rows.length > 0;
}
