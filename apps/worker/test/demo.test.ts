import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BUILTIN_ROLES, DEMO_PEOPLE, DEMO_PERMISSIONS, PERMISSIONS } from "@flawtrail/core";
import { demoOn, demoResetAt, demoState, getPrisma, keepLight, storeAsset } from "@flawtrail/db";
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

  it("starts over at the time in DEMO_RESET_AT", () => {
    expect(demoResetAt({})).toBe(180);
    expect(demoResetAt({ DEMO_RESET_AT: "4:15" })).toBe(255);
    expect(() => demoResetAt({ DEMO_RESET_AT: "24:00" })).toThrow("DEMO_RESET_AT");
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
      "agent.submit", "agents.manage", "ai.use", "components.manage", "engagements.lock", "fields.manage", "imports.run", "library.manage", "plugins.manage", "settings.manage", "systems.manage", "themes.manage", "users.manage",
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
  const prisma = () => getPrisma();
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

  beforeAll(async () => {
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    vi.stubEnv("SECRETS_KEY", "a-key-for-tests-only-of-more-than-32-characters");
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "demo-uploads-"));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await migrate();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await getPrisma().$disconnect();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await rm(uploads, { recursive: true, force: true });
  });

  it("is never emptied when nobody made it a demo", async () => {
    await prisma().vendor.create({ data: { name: "Somebody real" } });
    expect(await demoState(prisma())).toBe("none");
    expect(await startOver(prisma(), new Date())).toBe(false);
    expect(await startOverWhenDue(prisma())).toBe(false);
    expect(await prisma().vendor.count()).toBe(1);
  });

  it("doesn't become a demo while somebody uses it", async () => {
    const role = await prisma().role.create({ data: { key: "x", name: "X", permissions: [] } });
    const user = await prisma().user.create({ data: { email: "real@example.com", name: "Real", roleId: role.id } });
    await prisma().system.create({ data: { key: "REAL", name: "Real" } });
    await expect(setUpDemo(prisma())).rejects.toThrow(SetupError);
    expect(await demoState(prisma())).toBe("none");
    expect(await prisma().system.count()).toBe(1);
    await prisma().system.deleteMany();
    await prisma().user.delete({ where: { id: user.id } });
    await prisma().role.delete({ where: { id: role.id } });
    await prisma().vendor.deleteMany();
  });

  it("doesn't become a demo where anybody ever did something, also when little is left of it", async () => {
    // The setup's own line isn't somebody.
    await prisma().activityEvent.create({ data: { action: "created_user", entityType: "user", metadata: { setup: true } } });
    const { id } = await prisma().activityEvent.create({ data: { action: "updated_settings", entityType: "settings" } });
    await expect(setUpDemo(prisma())).rejects.toThrow(SetupError);
    expect(await demoState(prisma())).toBe("none");
    await prisma().activityEvent.delete({ where: { id } });
  });

  it("is filled once, with people who have no password", async () => {
    await setUpDemo(prisma());
    expect(await demoState(prisma())).toBe("ready");
    const engagements = await prisma().engagement.count();
    expect(engagements).toBeGreaterThan(5);
    expect(await prisma().user.count({ where: { passwordHash: { not: null } } })).toBe(0);
    expect(await prisma().orgSettings.findUnique({ where: { id: "org" } })).toMatchObject({ passwordLogin: false, passkeyLogin: false });
    // Every start of the containers runs this again.
    const { filledAt } = await prisma().demo.findUniqueOrThrow({ where: { id: "demo" } });
    await setUpDemo(prisma());
    expect((await prisma().demo.findUniqueOrThrow({ where: { id: "demo" } })).filledAt).toEqual(filledAt);
    expect(await prisma().engagement.count()).toBe(engagements);
  });

  it("starts over when it was filled before the last night, once, and leaves nothing behind", async () => {
    const before = { engagements: await prisma().engagement.count(), findings: await prisma().finding.count(), events: await prisma().activityEvent.count() };
    const lead = await prisma().user.findUniqueOrThrow({ where: { email: DEMO_PEOPLE[0].email } });
    await prisma().system.create({ data: { key: "RUDE", name: "Something rude" } });
    await prisma().userSession.create({ data: { userId: lead.id, tokenHash: "x", method: "demo", expiresAt: new Date(Date.now() + 1000) } });
    const picture = await storeAsset(Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex"), { kind: "image", userId: lead.id });
    const files = async () => (await readdir(uploads, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).length;
    await keepLight(prisma(), picture.path, Buffer.alloc(10));
    expect(await files()).toBe(2);
    expect(await startOverWhenDue(prisma())).toBe(false);

    await prisma().demo.updateMany({ data: { filledAt: daysAgo(2) } });
    // Two workers notice at the same moment.
    expect((await Promise.all([startOverWhenDue(prisma()), startOverWhenDue(prisma())])).filter(Boolean)).toHaveLength(1);
    expect(await demoState(prisma())).toBe("ready");
    expect(await prisma().system.count({ where: { key: "RUDE" } })).toBe(0);
    expect(await prisma().userSession.count()).toBe(0);
    expect(await files()).toBe(0);
    expect({ engagements: await prisma().engagement.count(), findings: await prisma().finding.count(), events: await prisma().activityEvent.count() }).toEqual(before);
  });

  it("starts over early when people filled it up", async () => {
    await prisma().system.create({ data: { key: "MORE", name: "More" } });
    await prisma().asset.createMany({ data: [1, 2].map((n) => ({ kind: "pdf", mime: "application/pdf", size: 300 * 1024 * 1024, sha256: `x${n}`, path: `not/there-${n}.pdf` })) });
    expect(await startOverWhenDue(prisma())).toBe(true);
    expect(await prisma().system.count({ where: { key: "MORE" } })).toBe(0);
    expect(await startOverWhenDue(prisma())).toBe(false);
  });

  it("is tried again after something went wrong, or whoever began was stopped", async () => {
    // Somebody is at it.
    await prisma().demo.updateMany({ data: { filledAt: null, startedAt: new Date() } });
    expect(await demoState(prisma())).toBe("filling");
    expect(await startOverWhenDue(prisma())).toBe(false);
    // They were stopped ten minutes ago, halfway.
    await prisma().demo.updateMany({ data: { startedAt: new Date(Date.now() - 600_000) } });
    await prisma().finding.deleteMany();
    expect(await startOverWhenDue(prisma())).toBe(true);
    expect(await prisma().finding.count()).toBeGreaterThan(10);
  });

  it("is over when it is set up without DEMO: visitors are out, and nothing can empty it again", async () => {
    const lead = await prisma().user.findUniqueOrThrow({ where: { email: DEMO_PEOPLE[0].email } });
    const session = (method: string) => prisma().userSession.create({ data: { userId: lead.id, tokenHash: method, method, expiresAt: new Date(Date.now() + 60_000) } });
    await Promise.all([session("demo"), session("password")]);
    expect(await endDemo(prisma())).toBe(true);
    expect((await prisma().userSession.findMany()).map((s) => s.method)).toEqual(["password"]);
    expect(await demoState(prisma())).toBe("none");
    expect(await startOver(prisma(), new Date())).toBe(false);
    // DEMO=true again: by now it is somebody's.
    await expect(setUpDemo(prisma())).rejects.toThrow(SetupError);
    expect(await prisma().finding.count()).toBeGreaterThan(10);
    expect(await endDemo(prisma())).toBe(false);
  });
});
