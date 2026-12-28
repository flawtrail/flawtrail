import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrisma } from "@flawtrail/db";
import { comingUp, confirmLock, lockAway, lookAfterCleanUps, newLock } from "@flawtrail/db/lock";
import { testDatabase } from "./database";
import { fullEngagement, neighbour, people, type Full, type People } from "./full-engagement";

// Deleting after a time, against a real PostgreSQL in a database of its own: nothing goes
// without being announced twice, and nothing goes that wasn't chosen.

await testDatabase("_clean_up_test");
const DAY = 86_400_000;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!process.env.TEST_DATABASE_URL)("deleting after a time", () => {
  const p = () => getPrisma();
  let uploads: string;
  let w: People;
  let e: Full;
  /** Delivered on 12 March 2026, so with six months the time comes on 12 September. */
  const day = (date: string) => new Date(`${date}T10:00:00Z`);
  const DUE = "2026-09-12T09:30:15.123Z";

  beforeAll(async () => {
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "clean-up-uploads-"));
  });
  afterAll(() => rm(uploads, { recursive: true, force: true }));
  beforeEach(async () => {
    const tables = await p().$queryRaw<{ t: string }[]>`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await p().$executeRawUnsafe(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`);
    await rm(uploads, { recursive: true, force: true });
    w = await people(p());
    e = await fullEngagement(p(), w);
  });

  const organisation = (cleanUpMonths: number, ...cleanUpWhat: string[]) => p().orgSettings.upsert({ where: { id: "org" }, create: { id: "org", cleanUpMonths, cleanUpWhat }, update: { cleanUpMonths, cleanUpWhat } });
  const customer = (cleanUpMonths: number | null, ...cleanUpWhat: string[]) => p().customer.update({ where: { id: w.customer.id }, data: { cleanUpMonths, cleanUpWhat } });
  const plan = () => p().engagementCleanUp.findUnique({ where: { engagementId: e.id } });
  /** What a round writes in the audit log. */
  async function round(date: string) {
    const ids = await lookAfterCleanUps(day(date));
    return (await p().activityEvent.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "asc" } })).map((a) => [a.action, a.metadata]);
  }
  const files = async () => (await readdir(uploads, { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).length;
  /** All the way, for tests about what is deleted. */
  async function until() {
    await round("2026-08-13");
    await round("2026-09-05");
    return round("2026-09-12");
  }

  it("is off until somebody turns it on", async () => {
    expect(await round("2036-01-01")).toEqual([]);
    expect(await comingUp(p(), {}, day("2036-01-01"))).toEqual([]);
    expect(await p().evidence.count()).toBe(2);
  });

  it("announces 30 days before, reminds 7 days before, and deletes on the day", async () => {
    await organisation(6, "evidence");
    expect(await round("2026-08-10")).toEqual([]);
    expect((await comingUp(p(), {}, day("2026-08-10"))).map((c) => [c.engagement.code, c.dueAt.toISOString(), c.announced])).toEqual([["NORD-26-001", DUE, false]]);
    // Thirty whole days from the moment it is said.
    expect(await round("2026-08-13")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2026-09-12T10:00:00.000Z" }]]);
    expect(await round("2026-08-15")).toEqual([]);
    expect((await comingUp(p(), {}, day("2026-08-15")))[0]).toMatchObject({ announced: true, what: ["evidence"] });
    expect(await round("2026-09-06")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2026-09-13T10:00:00.000Z", again: true }]]);
    expect(await round("2026-09-12")).toEqual([]);
    expect(await p().evidence.count()).toBe(2);
    expect(await round("2026-09-13")).toEqual([["cleaned_up", { code: "NORD-26-001", what: ["evidence"], evidence: 2, files: 3 }]]);
    expect(await p().evidence.count()).toBe(0);
    expect(await round("2026-09-14")).toEqual([]);
    expect(await comingUp(p(), {}, day("2026-09-14"))).toEqual([]);
    expect(await plan()).toMatchObject({ what: [], dueAt: null, done: ["evidence"] });
  });

  it("deletes nothing at once when it is turned on for engagements that are years old", async () => {
    await organisation(1, "evidence", "comments", "activity");
    const [[action, said] = []] = await round("2030-01-01");
    expect([action, said]).toEqual(["announced_clean_up", { code: "NORD-26-001", what: ["evidence", "comments", "activity"], due: "2030-01-31T10:00:00.000Z" }]);
    // The worker was off for a year: the reminder comes first all the same.
    expect((await round("2031-01-01"))[0]).toMatchObject(["announced_clean_up", { due: "2031-01-08T10:00:00.000Z", again: true }]);
    expect(await round("2031-01-07")).toEqual([]);
    expect(await p().evidence.count()).toBe(2);
    expect((await round("2031-01-08"))[0]).toMatchObject(["cleaned_up", { evidence: 2, comments: 3, notes: 2, versions: 1 }]);
  });

  it("deletes the evidence everywhere, and nothing else", async () => {
    await organisation(6, "evidence");
    await neighbour(p(), w, e);
    const before = await p().finding.findMany({ orderBy: { id: "asc" } });
    const there = await files();
    await until();
    expect(await p().inboxEvidence.count()).toBe(0);
    // The other engagement keeps the same picture.
    expect(await p().evidence.findMany({ select: { assetId: true } })).toEqual([{ assetId: e.shots[1]!.id }]);
    expect((await p().asset.findMany({ select: { id: true } })).map((a) => a.id).sort()).toEqual([e.inText.id, e.shots[1]!.id, e.report.id].sort());
    expect(await files()).toBe(there - 2);
    const version = await p().reportVersion.findFirstOrThrow();
    expect(version.data).toEqual({ findings: [{ title: e.secret, evidence: [] }], activity: { entries: [{ command: e.secret }], more: 0 } });
    expect(version.pdfAssetId).toBe(e.report.id);
    expect(await p().finding.findMany({ where: { engagementId: e.id }, orderBy: { id: "asc" } })).toEqual(before.filter((f) => f.engagementId === e.id));
    expect(await p().comment.count()).toBe(3);
    expect(await p().removedFile.count()).toBe(0);
  });

  it("deletes comments, notes and earlier versions, and the details in the audit log", async () => {
    await organisation(6, "comments", "activity");
    const said = await until();
    expect(said[0]).toMatchObject(["cleaned_up", { what: ["comments", "activity"], comments: 3, notes: 2, versions: 1, events: 3 }]);
    expect([await p().comment.count(), await p().commentThread.count(), await p().engagementNote.count(), await p().findingVersion.count()]).toEqual([0, 0, 0, 0]);
    expect(await p().activityEvent.findFirst({ where: { action: "created_finding" } })).toMatchObject({ actorId: w.kari.id, metadata: {}, findingId: null });
    expect(await p().evidence.count()).toBe(2);
    expect(await p().finding.count()).toBe(3);
  });

  it("deletes the activity log, also from the reports that show it", async () => {
    await organisation(6, "log");
    expect((await until())[0]).toMatchObject(["cleaned_up", { what: ["log"], log: 1 }]);
    expect(await p().logEntry.count()).toBe(0);
    expect((await p().reportVersion.findFirstOrThrow()).data).toEqual({ findings: [{ title: e.secret, evidence: [{ assetId: e.replaced.id }] }] });
    expect([await p().engagementNote.count(), await p().testRequest.count(), await p().evidence.count()]).toEqual([2, 1, 2]);
  });

  describe("the whole engagement", () => {
    it("goes with everything, and leaves a line that says how much", async () => {
      await organisation(6, "engagement", "evidence");
      const other = await neighbour(p(), w, e);
      const said = await until();
      expect(said).toEqual([["cleaned_up", expect.objectContaining({ code: "NORD-26-001", title: "Portal test", what: ["engagement"], findings: 3, evidence: 2, comments: 3, reports: 1 })]]);
      expect((await p().engagement.findMany()).map((x) => x.code)).toEqual(["NORD-26-002"]);
      expect(await p().finding.count({ where: { engagementId: { not: other.id } } })).toBe(0);
      expect(await p().inboxItem.count()).toBe(0);
      expect(await p().pluginStore.count()).toBe(0);
      expect(await p().testRequest.count()).toBe(0);
      expect(await p().job.count()).toBe(0);
      // Only the evidence that the other engagement has too.
      expect((await p().asset.findMany()).map((a) => a.id)).toEqual([e.shots[1]!.id]);
      expect(await files()).toBe(1);
      expect(JSON.stringify(await p().activityEvent.findMany())).not.toContain(e.secret);
    });

    it("waits while a finding is open, and says so", async () => {
      await organisation(6, "engagement");
      await p().finding.update({ where: { id: e.first.id }, data: { status: "in_progress" } });
      expect(await until()).toEqual([]);
      expect(await plan()).toMatchObject({ waits: "1 finding is still open." });
      expect((await comingUp(p(), {}, day("2026-09-20")))[0]).toMatchObject({ waits: "1 finding is still open." });
      await p().finding.update({ where: { id: e.first.id }, data: { status: "resolved" } });
      expect(await round("2026-09-21")).toHaveLength(1);
      expect(await p().engagement.count()).toBe(0);
    });

    it("goes when it is locked away too, with its file, and nothing else of it does", async () => {
      await organisation(6, "evidence", "comments");
      const passphrase = await newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" });
      await confirmLock(p(), { engagementId: e.id, userId: w.kari.id, passphrase });
      await lockAway(e.id);
      expect(await until()).toEqual([]);
      expect(await files()).toBe(1);
      await organisation(6, "engagement");
      await round("2026-10-01");
      await round("2026-10-25");
      expect(await round("2026-11-02")).toEqual([["cleaned_up", expect.objectContaining({ findings: 3, files: 5 })]]);
      expect(await p().engagement.count()).toBe(0);
      expect(await files()).toBe(0);
    });
  });

  describe("changes until the last moment", () => {
    it("counts a customer's own time, also when that is never", async () => {
      await organisation(6, "evidence");
      await customer(0);
      expect(await round("2030-01-01")).toEqual([]);
      await customer(12, "comments");
      expect(await round("2026-09-20")).toEqual([]);
      expect(await round("2027-02-20")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["comments"], due: "2027-03-22T10:00:00.000Z" }]]);
    });

    it("stops when it is turned off, and announces again when it is turned on", async () => {
      await organisation(6, "evidence");
      await round("2026-08-13");
      await round("2026-09-05");
      await organisation(0, "evidence");
      expect(await round("2026-09-20")).toEqual([]);
      expect(await plan()).toMatchObject({ dueAt: null, remindedAt: null });
      await organisation(6, "evidence");
      expect(await round("2026-09-21")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2026-10-21T10:00:00.000Z" }]]);
      expect(await p().evidence.count()).toBe(2);
    });

    it("announces again when more is going to be deleted, and not when it is less", async () => {
      await organisation(6, "evidence", "comments");
      await round("2026-08-20");
      await organisation(6, "evidence");
      expect(await round("2026-08-21")).toEqual([]);
      expect(await plan()).toMatchObject({ what: ["evidence"] });
      await organisation(6, "evidence", "activity");
      expect(await round("2026-08-22")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence", "activity"], due: "2026-09-21T10:00:00.000Z" }]]);
    });

    it("waits when somebody keeps it longer, or when it was opened or delivered again", async () => {
      await organisation(6, "evidence");
      await round("2026-08-13");
      await round("2026-09-05");
      await p().engagement.update({ where: { id: e.id }, data: { keepUntil: day("2027-06-01"), keepReason: "A dispute" } });
      expect(await round("2026-09-20")).toEqual([]);
      expect(await plan()).toMatchObject({ dueAt: null });
      expect(await round("2027-05-05")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2027-06-04T10:00:00.000Z" }]]);
      await p().engagement.update({ where: { id: e.id }, data: { status: "reporting" } });
      expect(await round("2027-07-01")).toEqual([]);
      await p().engagement.update({ where: { id: e.id }, data: { status: "delivered", deliveredAt: day("2027-07-02") } });
      expect(await round("2027-07-03")).toEqual([]);
      expect(await plan()).toMatchObject({ dueAt: null });
    });

    it("deletes what came with a new delivery after its time", async () => {
      await organisation(6, "evidence");
      await until();
      await p().evidence.create({ data: { findingId: e.first.id, kind: "text", body: "new" } });
      expect(await round("2030-01-01")).toEqual([]);
      await p().engagement.update({ where: { id: e.id }, data: { deliveredAt: day("2030-01-01") } });
      expect((await round("2030-08-01"))[0]).toMatchObject(["announced_clean_up", { what: ["evidence"] }]);
    });

    it("waits for the PDF of a delivered report: until then only the evidence shows what was in it", async () => {
      await organisation(6, "evidence");
      await p().reportVersion.updateMany({ data: { pdfAssetId: null } });
      expect(await until()).toEqual([]);
      expect(await plan()).toMatchObject({ waits: expect.stringContaining("PDF") });
      expect(await p().evidence.count()).toBe(2);
    });
  });

  it("only reminds of locking away when that is all there is to do, and does it once", async () => {
    await organisation(6, "remind");
    expect(await round("2026-08-20")).toEqual([]);
    expect(await round("2026-09-20")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["remind"] }]]);
    expect(await round("2026-09-21")).toEqual([]);
    expect(await plan()).toMatchObject({ dueAt: null, done: ["remind"] });
    expect(await p().evidence.count()).toBe(2);
  });
});
