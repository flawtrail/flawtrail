import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPrisma, queuePluginSchedules } from "@flawtrail/db";

// When a plugin's schedules run, against a real PostgreSQL (database.ts).
const hasDb = !!process.env.TEST_DATABASE_URL;
const prisma = getPrisma();
const pluginId = `test-${randomUUID().slice(0, 8)}`;
const fetch = { pluginId, name: "fetch" };
const MINUTE = 60_000;

const jobs = () => prisma.job.findMany({ where: { type: "plugin", payload: { path: ["pluginId"], equals: pluginId } } });
const done = () => prisma.job.deleteMany({ where: { type: "plugin", payload: { path: ["pluginId"], equals: pluginId } } });
/** Every 15 minutes, and it began this long ago. */
const began = (ago: number) => prisma.pluginSchedule.update({ where: { pluginId_name: fetch }, data: { startedAt: new Date(Date.now() - ago), nextRunAt: new Date(Date.now() - ago + 15 * MINUTE) } });
const next = async () => Math.round(((await prisma.pluginSchedule.findUniqueOrThrow({ where: { pluginId_name: fetch } })).nextRunAt.getTime() - Date.now()) / 1000);

describe.skipIf(!hasDb)("schedules of plugins", () => {
  beforeAll(async () => {
    const account = await prisma.user.create({ data: { name: "Test plugin", email: `${pluginId}@plugins.invalid`, kind: "agent", role: { create: { key: pluginId, name: "Test", permissions: [] } } } });
    await prisma.plugin.create({ data: { id: pluginId, enabled: true, accountId: account.id, hookToken: pluginId, schedules: { create: { name: "fetch", everyMs: 15 * MINUTE, nextRunAt: new Date() } } } });
  });
  beforeEach(done);
  afterAll(async () => {
    await done();
    const { accountId } = await prisma.plugin.delete({ where: { id: pluginId } });
    await prisma.user.delete({ where: { id: accountId } });
    await prisma.role.delete({ where: { key: pluginId } });
    await prisma.$disconnect();
  });

  it("starts one that isn't due yet, once", async () => {
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(prisma, fetch)).toBe(1);
    expect((await jobs()).map((j) => j.payload)).toEqual([{ ...fetch, kind: "schedule" }]);
    // Its next turn is a whole round later.
    expect(await next()).toBeGreaterThan(14 * 60);
  });

  it("runs once more as soon as it can when it is asked too soon", async () => {
    await began(20_000);
    expect(await queuePluginSchedules(prisma, fetch)).toBe(0);
    expect(await next()).toBeGreaterThan(35);
    expect(await next()).toBeLessThanOrEqual(40);
    // Asking again changes nothing.
    expect(await queuePluginSchedules(prisma, fetch)).toBe(0);
    expect(await next()).toBeGreaterThan(35);
    expect(await jobs()).toEqual([]);

    // While the last turn is still at it, the next one waits for it.
    await prisma.job.create({ data: { type: "plugin", status: "running", payload: { ...fetch, kind: "schedule" } } });
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(prisma, fetch)).toBe(0);
    expect(await next()).toBeLessThanOrEqual(0);
    await queuePluginSchedules(prisma);
    expect(await jobs()).toHaveLength(1);
    await done();
    await queuePluginSchedules(prisma);
    expect(await jobs()).toHaveLength(1);
  });

  it("is started at most once a minute, however often somebody presses", async () => {
    await began(5 * MINUTE);
    const pressed = await Promise.all(Array.from({ length: 5 }, () => queuePluginSchedules(prisma, fetch)));
    expect(pressed.reduce((a, b) => a + b)).toBe(1);
    await done();
    expect(await queuePluginSchedules(prisma, fetch)).toBe(0);
    await began(MINUTE + 1000);
    expect(await queuePluginSchedules(prisma, fetch)).toBe(1);
  });

  it("isn't started while the plugin is off, and never another plugin's", async () => {
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(prisma, { ...fetch, name: "else" })).toBe(0);
    expect(await queuePluginSchedules(prisma, { ...fetch, pluginId: "another" })).toBe(0);
    await prisma.plugin.update({ where: { id: pluginId }, data: { enabled: false } });
    expect(await queuePluginSchedules(prisma, fetch)).toBe(0);
  });
});
