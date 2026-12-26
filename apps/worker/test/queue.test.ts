import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@flawtrail/db";

// Runs against a real PostgreSQL, in a database for tests (database.ts).
const hasDb = !!process.env.TEST_DATABASE_URL;

const TYPE = `test-${randomUUID().slice(0, 8)}`;
let prisma: PrismaClient;
let queue: typeof import("../src/queue");

beforeAll(async () => {
  if (!hasDb) return;
  prisma = (await import("@flawtrail/db")).getPrisma();
  queue = await import("../src/queue");
});
afterAll(async () => {
  if (!hasDb) return;
  await prisma.job.deleteMany({ where: { type: TYPE } });
  await prisma.$disconnect();
});

const add = (n: number, data: Record<string, unknown> = {}) =>
  prisma.job.createManyAndReturn({ data: Array.from({ length: n }, (_, i) => ({ type: TYPE, payload: { i }, ...data })) });

describe.skipIf(!hasDb)("job queue", () => {
  it("never gives the same job to two workers", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    await add(5);
    const claims = await Promise.all(Array.from({ length: 8 }, (_, i) => queue.claimJob(prisma, `w${i}`, [TYPE])));
    const ids = claims.filter((j) => j).map((j) => j!.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(claims.filter((j) => j === null)).toHaveLength(3);
    expect(claims.every((j) => !j || (j.status === "running" && j.attempts === 1))).toBe(true);
  });

  it("only claims job types the worker knows, and only when due", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    await add(1, { runAfter: new Date(Date.now() + 60_000) });
    expect(await queue.claimJob(prisma, "w", [TYPE])).toBeNull();
    await add(1);
    expect(await queue.claimJob(prisma, "w", ["something-else"])).toBeNull();
    expect(await queue.claimJob(prisma, "w", [TYPE])).not.toBeNull();
  });

  it("retries a failed attempt later, then gives up", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    await add(1, { maxAttempts: 2 });
    const first = (await queue.claimJob(prisma, "w", [TYPE]))!;
    expect(await queue.failJob(prisma, first, "boom")).toBe(true);
    const queued = await prisma.job.findUniqueOrThrow({ where: { id: first.id } });
    expect(queued.status).toBe("queued");
    expect(queued.runAfter.getTime()).toBeGreaterThan(Date.now());

    await prisma.job.update({ where: { id: first.id }, data: { runAfter: new Date() } });
    const second = (await queue.claimJob(prisma, "w", [TYPE]))!;
    expect(second.attempts).toBe(2);
    expect(await queue.failJob(prisma, second, "boom again")).toBe(false);
    const failed = await prisma.job.findUniqueOrThrow({ where: { id: first.id } });
    expect(failed).toMatchObject({ status: "failed", error: "boom again", lockedBy: null });
    expect(failed.finishedAt).not.toBeNull();
  });

  it("puts jobs of a worker that died back in the queue", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    const [a, b] = await add(2, { maxAttempts: 2 });
    const old = new Date(Date.now() - 120_000);
    await prisma.job.update({ where: { id: a!.id }, data: { status: "running", attempts: 1, lockedAt: old, lockedBy: "dead" } });
    await prisma.job.update({ where: { id: b!.id }, data: { status: "running", attempts: 2, lockedAt: old, lockedBy: "dead" } });
    await queue.reclaimStaleJobs(prisma, 75_000);
    expect(await prisma.job.findUniqueOrThrow({ where: { id: a!.id } })).toMatchObject({ status: "queued", lockedBy: null });
    expect(await prisma.job.findUniqueOrThrow({ where: { id: b!.id } })).toMatchObject({ status: "failed", error: "The worker stopped while working on this." });
  });

  it("leaves a job alone that another worker has by now", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    await add(1, { maxAttempts: 3 });
    const late = (await queue.claimJob(prisma, "late", [TYPE]))!;
    await prisma.job.update({ where: { id: late.id }, data: { status: "queued", lockedAt: null, lockedBy: null } });
    const other = (await queue.claimJob(prisma, "other", [TYPE]))!;
    await queue.failJob(prisma, late, "too late");
    await queue.completeJob(prisma, late, { from: "late" });
    expect(await prisma.job.findUniqueOrThrow({ where: { id: late.id } })).toMatchObject({ status: "running", lockedBy: "other", error: null });
    await queue.completeJob(prisma, other, { from: "other" });
    await queue.failJob(prisma, late, "even later");
    expect(await prisma.job.findUniqueOrThrow({ where: { id: late.id } })).toMatchObject({ status: "done", result: { from: "other" } });
  });

  it.each(["America/New_York", "Asia/Tokyo"])("keeps time in a database that is set to %s", async (zone) => {
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set("options", `-c timezone=${zone}`);
    // A second client, beside the one the tests share.
    const { getPrisma } = await import("@flawtrail/db");
    const shared = globalThis.__flawtrailPrisma;
    globalThis.__flawtrailPrisma = undefined;
    vi.stubEnv("DATABASE_URL", url.href);
    const there = getPrisma();
    globalThis.__flawtrailPrisma = shared;
    vi.unstubAllEnvs();
    try {
      expect(await there.$queryRaw`SELECT current_setting('TimeZone') AS zone`).toEqual([{ zone }]);
      await prisma.job.deleteMany({ where: { type: TYPE } });
      await add(1, { runAfter: new Date(Date.now() + 60_000) });
      expect(await queue.claimJob(there, "w", [TYPE])).toBeNull();
      await add(1);
      const job = (await queue.claimJob(there, "w", [TYPE]))!;
      expect(Math.abs((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).lockedAt!.getTime() - Date.now())).toBeLessThan(10_000);
      await queue.reclaimStaleJobs(there, 75_000);
      expect(await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: "running" });
    } finally {
      await there.$disconnect();
    }
  });

  it("hands a job back on shutdown without spending an attempt", async () => {
    await prisma.job.deleteMany({ where: { type: TYPE } });
    await add(1);
    const job = (await queue.claimJob(prisma, "w", [TYPE]))!;
    await queue.releaseJob(prisma, job, "w");
    expect(await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: "queued", attempts: 0, lockedBy: null });
  });
});
