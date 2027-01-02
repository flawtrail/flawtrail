import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BUILTIN_ROLES, DEMO_PEOPLE, DEMO_PERMISSIONS, PERMISSIONS } from "@flawtrail/core";
import { demoOn, demoResetEvery, demoResets, demoState, db, keepLight, storeAsset, addAll, all, closeDb, count, there } from "@flawtrail/db";
import { endDemo, setUpDemo, startOver, startOverWhenDue } from "@flawtrail/db/demo";
import { PEOPLE } from "../../../packages/db/src/seed/org";
import { SetupError } from "../../../packages/db/src/setup/error";
import { migrate } from "../../../packages/db/src/setup/migrate";

// A demo empties its database, so this file has one of its own.
const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe("a demo", () => {
  it("is one only when DEMO says so in as many words", () => {
    for (const v of [undefined, "", "false", "0", "1", "yes"]) expect(demoOn({ DEMO: v })).toBe(false);
    expect(demoOn({ DEMO: " true " })).toBe(true);
  });

  it("lasts as many minutes as DEMO_RESET_EVERY says", () => {
    expect(demoResetEvery({})).toBe(30);
    expect(demoResetEvery({ DEMO_RESET_EVERY: " 45 " })).toBe(45);
    for (const wrong of ["0", "9", "1441", "30.5", "03:00"]) expect(() => demoResetEvery({ DEMO_RESET_EVERY: wrong }), wrong).toThrow("DEMO_RESET_EVERY");
  });

  it("starts over at every whole and half hour", () => {
    const at = (time: string) => new Date(`2026-12-29T${time}Z`);
    expect(demoResets(at("14:29:59.999").getTime())).toEqual({ last: at("14:00:00"), next: at("14:30:00") });
    expect(demoResets(at("14:30:00").getTime())).toEqual({ last: at("14:30:00"), next: at("15:00:00") });
  });

  it("lets visitors be people who are there, in the roles it says", () => {
    for (const p of DEMO_PEOPLE) {
      const there = PEOPLE.find((x) => x.email === p.email);
      expect(there, p.email).toMatchObject({ name: p.name });
      expect(BUILTIN_ROLES.find((r) => r.key === there!.role)?.name).toBe(p.role);
    }
  });

  it("keeps back what reaches beyond the work itself", () => {
    // A new permission has to be put on one side or the other.
    expect(Object.keys(PERMISSIONS).filter((p) => !(DEMO_PERMISSIONS as readonly string[]).includes(p)).sort()).toEqual([
      "agent.submit", "agents.manage", "ai.use", "components.manage", "engagements.lock", "fields.manage", "imports.run", "inventory.manage", "inventory.originals", "library.manage", "plugins.manage", "settings.manage", "systems.manage", "themes.manage", "users.manage",
    ]);
  });
});

describe.skipIf(!testDb)("its database", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_demo`;
  const admin = async (sql: string) => {
    const db = new Client({ connectionString: testDb });
    await db.connect();
    await db.query(sql).finally(() => db.end());
  };
  let uploads: string;
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    vi.stubEnv("SECRETS_KEY", "a-key-for-tests-only-of-more-than-32-characters");
    // Once a day, so no reset is due while these run.
    vi.stubEnv("DEMO_RESET_EVERY", "1440");
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "demo-uploads-"));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await migrate();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeDb();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await rm(uploads, { recursive: true, force: true });
  });

  it("is never emptied when nobody made it a demo", async () => {
    await db.Vendor.create({ name: "Somebody real" });
    expect(await demoState(db)).toBe("none");
    expect(await startOver(db, new Date())).toBe(false);
    expect(await startOverWhenDue(db)).toBe(false);
    expect(await count(db.Vendor)).toBe(1);
  });

  it("doesn't become a demo while somebody uses it", async () => {
    const role = await db.Role.create({ key: "x", name: "X", permissions: [] });
    const user = await db.User.create({ email: "real@example.com", name: "Real", roleId: role.id });
    await db.System.create({ key: "REAL", name: "Real" });
    await expect(setUpDemo(db)).rejects.toThrow(SetupError);
    expect(await demoState(db)).toBe("none");
    expect(await count(db.System)).toBe(1);
    await db.System.where(all()).deleteAndCount();
    there(await db.User.where({ id: user.id }).deleteFirst());
    there(await db.Role.where({ id: role.id }).deleteFirst());
    await db.Vendor.where(all()).deleteAndCount();
  });

  it("doesn't become a demo where anybody ever did something, also when little is left of it", async () => {
    // The setup's own line isn't somebody.
    await db.ActivityEvent.create({ action: "created_user", entityType: "user", metadata: { setup: true } });
    const { id } = await db.ActivityEvent.create({ action: "updated_settings", entityType: "settings" });
    await expect(setUpDemo(db)).rejects.toThrow(SetupError);
    expect(await demoState(db)).toBe("none");
    there(await db.ActivityEvent.where({ id }).deleteFirst());
  });

  it("is filled once, with people who have no password", async () => {
    await setUpDemo(db);
    expect(await demoState(db)).toBe("ready");
    const engagements = await count(db.Engagement);
    expect(engagements).toBeGreaterThan(5);
    expect(await count(db.User.where((u) => u.passwordHash.isNotNull()))).toBe(0);
    expect(await db.OrgSettings.first({ id: "org" })).toMatchObject({ passwordLogin: false, passkeyLogin: false });
    // Every start of the containers runs this again.
    const { filledAt } = there(await db.Demo.first({ id: "demo" }));
    await setUpDemo(db);
    expect((there(await db.Demo.first({ id: "demo" }))).filledAt).toEqual(filledAt);
    expect(await count(db.Engagement)).toBe(engagements);
  });

  it("starts over when it was filled before it was due, once, and leaves nothing behind", async () => {
    const before = { engagements: await count(db.Engagement), findings: await count(db.Finding), events: await count(db.ActivityEvent) };
    const lead = there(await db.User.first({ email: DEMO_PEOPLE[0].email }));
    await db.System.create({ key: "RUDE", name: "Something rude" });
    await db.UserSession.create({ userId: lead.id, tokenHash: "x", method: "demo", expiresAt: new Date(Date.now() + 1000) });
    const files = async () => (await readdir(uploads, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => f.name).sort();
    // The screenshots in its asset inventory.
    const own = await files();
    expect(own).toHaveLength(26);
    const picture = await storeAsset(Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex"), { kind: "image", userId: lead.id });
    await keepLight(db, picture.path, Buffer.alloc(10));
    expect(await files()).toHaveLength(own.length + 2);
    expect(await startOverWhenDue(db)).toBe(false);

    await db.Demo.where(all()).updateAndCount({ filledAt: daysAgo(2) });
    // Two workers notice at the same moment.
    expect((await Promise.all([startOverWhenDue(db), startOverWhenDue(db)])).filter(Boolean)).toHaveLength(1);
    expect(await demoState(db)).toBe("ready");
    expect(await count(db.System.where({ key: "RUDE" }))).toBe(0);
    expect(await count(db.UserSession)).toBe(0);
    expect(await files()).toEqual(own);
    expect({ engagements: await count(db.Engagement), findings: await count(db.Finding), events: await count(db.ActivityEvent) }).toEqual(before);
  });

  it("starts over early when people filled it up", async () => {
    await db.System.create({ key: "MORE", name: "More" });
    await addAll(db, "Asset", [1, 2].map((n) => ({ kind: "pdf", mime: "application/pdf", size: 300 * 1024 * 1024, sha256: `x${n}`, path: `not/there-${n}.pdf` })));
    expect(await startOverWhenDue(db)).toBe(true);
    expect(await count(db.System.where({ key: "MORE" }))).toBe(0);
    expect(await startOverWhenDue(db)).toBe(false);
  });

  it("is tried again after something went wrong, or whoever began was stopped", async () => {
    // Somebody is at it.
    await db.Demo.where(all()).updateAndCount({ filledAt: null, startedAt: new Date() });
    expect(await demoState(db)).toBe("filling");
    expect(await startOverWhenDue(db)).toBe(false);
    // They were stopped ten minutes ago, halfway.
    await db.Demo.where(all()).updateAndCount({ startedAt: new Date(Date.now() - 600_000) });
    await db.Finding.where(all()).deleteAndCount();
    expect(await startOverWhenDue(db)).toBe(true);
    expect(await count(db.Finding)).toBeGreaterThan(10);
  });

  it("is over when it is set up without DEMO: visitors are out, and nothing can empty it again", async () => {
    const lead = there(await db.User.first({ email: DEMO_PEOPLE[0].email }));
    const session = (method: string) => db.UserSession.create({ userId: lead.id, tokenHash: method, method, expiresAt: new Date(Date.now() + 60_000) });
    await Promise.all([session("demo"), session("password")]);
    expect(await endDemo(db)).toBe(true);
    expect((await db.UserSession.all()).map((s) => s.method)).toEqual(["password"]);
    expect(await demoState(db)).toBe("none");
    expect(await startOver(db, new Date())).toBe(false);
    // DEMO=true again: by now it is somebody's.
    await expect(setUpDemo(db)).rejects.toThrow(SetupError);
    expect(await count(db.Finding)).toBeGreaterThan(10);
    expect(await endDemo(db)).toBe(false);
  });
});
