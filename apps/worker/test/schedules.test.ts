import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, queuePluginSchedules, and, closeDb, holds, there } from "@flawtrail/db";

// When a plugin's schedules run, against a real PostgreSQL (database.ts).
const hasDb = !!process.env.TEST_DATABASE_URL;
const pluginId = `test-${randomUUID().slice(0, 8)}`;
const fetch = { pluginId, name: "fetch" };
const MINUTE = 60_000;

const jobs = () => db.Job.where((j) => and(j.type.eq("plugin"), holds(j.payload, { pluginId }))).all();
const done = () => db.Job.where((j) => and(j.type.eq("plugin"), holds(j.payload, { pluginId }))).deleteAndCount();
/** Every 15 minutes, and it began this long ago. */
const began = (ago: number) => db.PluginSchedule.where(fetch).updateFirst({ startedAt: new Date(Date.now() - ago), nextRunAt: new Date(Date.now() - ago + 15 * MINUTE) }).then(there);
const next = async () => Math.round(((there(await db.PluginSchedule.where(fetch).first())).nextRunAt.getTime() - Date.now()) / 1000);

describe.skipIf(!hasDb)("schedules of plugins", () => {
  beforeAll(async () => {
    const account = await db.User.create({ name: "Test plugin", email: `${pluginId}@plugins.invalid`, kind: "agent", role: (r) => r.create({ key: pluginId, name: "Test", permissions: [] }) });
    await db.Plugin.create({ id: pluginId, enabled: true, accountId: account.id, hookToken: pluginId, schedules: (p) => p.create({ name: "fetch", everyMs: 15 * MINUTE, nextRunAt: new Date() }) });
  });
  beforeEach(done);
  afterAll(async () => {
    await done();
    const { accountId } = there(await db.Plugin.where({ id: pluginId }).deleteFirst());
    there(await db.User.where({ id: accountId }).deleteFirst());
    there(await db.Role.where({ key: pluginId }).deleteFirst());
    await closeDb();
  });

  it("starts one that isn't due yet, once", async () => {
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(db, fetch)).toBe(1);
    expect((await jobs()).map((j) => j.payload)).toEqual([{ ...fetch, kind: "schedule" }]);
    // Its next turn is a whole round later.
    expect(await next()).toBeGreaterThan(14 * 60);
  });

  it("runs once more as soon as it can when it is asked too soon", async () => {
    await began(20_000);
    expect(await queuePluginSchedules(db, fetch)).toBe(0);
    expect(await next()).toBeGreaterThan(35);
    expect(await next()).toBeLessThanOrEqual(40);
    // Asking again changes nothing.
    expect(await queuePluginSchedules(db, fetch)).toBe(0);
    expect(await next()).toBeGreaterThan(35);
    expect(await jobs()).toEqual([]);

    // While the last turn is still at it, the next one waits for it.
    await db.Job.create({ type: "plugin", status: "running", payload: { ...fetch, kind: "schedule" } });
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(db, fetch)).toBe(0);
    expect(await next()).toBeLessThanOrEqual(0);
    await queuePluginSchedules(db);
    expect(await jobs()).toHaveLength(1);
    await done();
    await queuePluginSchedules(db);
    expect(await jobs()).toHaveLength(1);
  });

  it("is started at most once a minute, however often somebody presses", async () => {
    await began(5 * MINUTE);
    const pressed = await Promise.all(Array.from({ length: 5 }, () => queuePluginSchedules(db, fetch)));
    expect(pressed.reduce((a, b) => a + b)).toBe(1);
    await done();
    expect(await queuePluginSchedules(db, fetch)).toBe(0);
    await began(MINUTE + 1000);
    expect(await queuePluginSchedules(db, fetch)).toBe(1);
  });

  it("isn't started while the plugin is off, and never another plugin's", async () => {
    await began(5 * MINUTE);
    expect(await queuePluginSchedules(db, { ...fetch, name: "else" })).toBe(0);
    expect(await queuePluginSchedules(db, { ...fetch, pluginId: "another" })).toBe(0);
    there(await db.Plugin.where({ id: pluginId }).updateFirst({ enabled: false }));
    expect(await queuePluginSchedules(db, fetch)).toBe(0);
  });
});
