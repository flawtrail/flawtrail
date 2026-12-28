import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, db, sql, there, type New } from "@flawtrail/db";

// Runs against a real PostgreSQL, in a database for tests (database.ts).
const hasDb = !!process.env.TEST_DATABASE_URL;

const TYPE = `test-${randomUUID().slice(0, 8)}`;
let queue: typeof import("../src/queue");

beforeAll(async () => {
  if (!hasDb) return;
  queue = await import("../src/queue");
});
afterAll(async () => {
  if (!hasDb) return;
  await db.Job.where({ type: TYPE }).deleteAndCount();
  await closeDb();
});

const add = (n: number, data: Partial<New<"Job">> = {}) => db.Job.createAll(Array.from({ length: n }, (_, i) => ({ type: TYPE, payload: { i }, ...data })));

describe.skipIf(!hasDb)("job queue", () => {
  it("never gives the same job to two workers", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    await add(5);
    const claims = await Promise.all(Array.from({ length: 8 }, (_, i) => queue.claimJob(db, `w${i}`, [TYPE])));
    const ids = claims.filter((j) => j).map((j) => j!.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(claims.filter((j) => j === null)).toHaveLength(3);
    expect(claims.every((j) => !j || (j.status === "running" && j.attempts === 1))).toBe(true);
  });

  it("only claims job types the worker knows, and only when due", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    await add(1, { runAfter: new Date(Date.now() + 60_000) });
    expect(await queue.claimJob(db, "w", [TYPE])).toBeNull();
    await add(1);
    expect(await queue.claimJob(db, "w", ["something-else"])).toBeNull();
    expect(await queue.claimJob(db, "w", [TYPE])).not.toBeNull();
  });

  it("retries a failed attempt later, then gives up", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    await add(1, { maxAttempts: 2 });
    const first = (await queue.claimJob(db, "w", [TYPE]))!;
    expect(await queue.failJob(db, first, "boom")).toBe(true);
    const queued = there(await db.Job.first({ id: first.id }));
    expect(queued.status).toBe("queued");
    expect(queued.runAfter.getTime()).toBeGreaterThan(Date.now());

    there(await db.Job.where({ id: first.id }).updateFirst({ runAfter: new Date() }));
    const second = (await queue.claimJob(db, "w", [TYPE]))!;
    expect(second.attempts).toBe(2);
    expect(await queue.failJob(db, second, "boom again")).toBe(false);
    const failed = there(await db.Job.first({ id: first.id }));
    expect(failed).toMatchObject({ status: "failed", error: "boom again", lockedBy: null });
    expect(failed.finishedAt).not.toBeNull();
  });

  it("puts jobs of a worker that died back in the queue", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    const [a, b] = await add(2, { maxAttempts: 2 });
    const old = new Date(Date.now() - 120_000);
    there(await db.Job.where({ id: a!.id }).updateFirst({ status: "running", attempts: 1, lockedAt: old, lockedBy: "dead" }));
    there(await db.Job.where({ id: b!.id }).updateFirst({ status: "running", attempts: 2, lockedAt: old, lockedBy: "dead" }));
    await queue.reclaimStaleJobs(db, 75_000);
    expect(there(await db.Job.first({ id: a!.id }))).toMatchObject({ status: "queued", lockedBy: null });
    expect(there(await db.Job.first({ id: b!.id }))).toMatchObject({ status: "failed", error: "The worker stopped while working on this." });
  });

  it("leaves a job alone that another worker has by now", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    await add(1, { maxAttempts: 3 });
    const late = (await queue.claimJob(db, "late", [TYPE]))!;
    there(await db.Job.where({ id: late.id }).updateFirst({ status: "queued", lockedAt: null, lockedBy: null }));
    const other = (await queue.claimJob(db, "other", [TYPE]))!;
    await queue.failJob(db, late, "too late");
    await queue.completeJob(db, late, { from: "late" });
    expect(there(await db.Job.first({ id: late.id }))).toMatchObject({ status: "running", lockedBy: "other", error: null });
    await queue.completeJob(db, other, { from: "other" });
    await queue.failJob(db, late, "even later");
    expect(there(await db.Job.first({ id: late.id }))).toMatchObject({ status: "done", result: { from: "other" } });
  });

  it.each(["America/New_York", "Asia/Tokyo"])("keeps time in a database that is set to %s", async (zone) => {
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set("options", `-c timezone=${zone}`);
    // Every connection from here on.
    await closeDb();
    vi.stubEnv("DATABASE_URL", url.href);
    try {
      expect(await db.rows(sql`SELECT current_setting('TimeZone') AS zone`, { zone: "text" })).toEqual([{ zone }]);
      await db.Job.where({ type: TYPE }).deleteAndCount();
      await add(1, { runAfter: new Date(Date.now() + 60_000) });
      expect(await queue.claimJob(db, "w", [TYPE])).toBeNull();
      await add(1);
      const job = (await queue.claimJob(db, "w", [TYPE]))!;
      expect(Math.abs((there(await db.Job.first({ id: job.id }))).lockedAt!.getTime() - Date.now())).toBeLessThan(10_000);
      await queue.reclaimStaleJobs(db, 75_000);
      expect(there(await db.Job.first({ id: job.id }))).toMatchObject({ status: "running" });
    } finally {
      await closeDb();
      vi.unstubAllEnvs();
    }
  });

  it("hands a job back on shutdown without spending an attempt", async () => {
    await db.Job.where({ type: TYPE }).deleteAndCount();
    await add(1);
    const job = (await queue.claimJob(db, "w", [TYPE]))!;
    await queue.releaseJob(db, job, "w");
    expect(there(await db.Job.first({ id: job.id }))).toMatchObject({ status: "queued", attempts: 0, lockedBy: null });
  });
});
