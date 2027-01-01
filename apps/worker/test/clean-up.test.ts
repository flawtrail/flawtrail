import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { all, asIs, count, db, everything, sql, there } from "@flawtrail/db";
import { comingUp, confirmLock, lockAway, lookAfterCleanUps, newLock } from "@flawtrail/db/lock";
import { testDatabase } from "./database";
import { fullEngagement, neighbour, people, type Full, type People } from "./full-engagement";

// Deleting after a time, against a real PostgreSQL in a database of its own: nothing goes
// without being announced twice, and nothing goes that wasn't chosen.

await testDatabase("_clean_up_test");
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!process.env.TEST_DATABASE_URL)("deleting after a time", () => {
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
    const tables = await db.rows(sql`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`, { t: "text" });
    await db.run(asIs(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`));
    await rm(uploads, { recursive: true, force: true });
    w = await people(db);
    e = await fullEngagement(db, w);
  });

  const organisation = (cleanUpMonths: number, ...cleanUpWhat: string[]) => db.OrgSettings.upsert({ create: { id: "org", cleanUpMonths, cleanUpWhat }, update: { cleanUpMonths, cleanUpWhat }, conflictOn: ["id"] });
  const customer = (cleanUpMonths: number | null, ...cleanUpWhat: string[]) => db.Customer.where({ id: w.customer.id }).updateFirst({ cleanUpMonths, cleanUpWhat }).then(there);
  const plan = () => db.EngagementCleanUp.first({ engagementId: e.id });
  /** What a round writes in the audit log. */
  async function round(date: string) {
    const ids = await lookAfterCleanUps(day(date));
    return (await db.ActivityEvent.where((a) => a.id.in(ids)).orderBy((a) => a.createdAt.asc()).all()).map((a) => [a.action, a.metadata]);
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
    expect(await comingUp(db, everything, day("2036-01-01"))).toEqual([]);
    expect(await count(db.Evidence)).toBe(2);
  });

  it("announces 30 days before, reminds 7 days before, and deletes on the day", async () => {
    await organisation(6, "evidence");
    expect(await round("2026-08-10")).toEqual([]);
    expect((await comingUp(db, everything, day("2026-08-10"))).map((c) => [c.engagement.code, c.dueAt.toISOString(), c.announced])).toEqual([["NORD-26-001", DUE, false]]);
    // Thirty whole days from the moment it is said.
    expect(await round("2026-08-13")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2026-09-12T10:00:00.000Z" }]]);
    expect(await round("2026-08-15")).toEqual([]);
    expect((await comingUp(db, everything, day("2026-08-15")))[0]).toMatchObject({ announced: true, what: ["evidence"] });
    expect(await round("2026-09-06")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2026-09-13T10:00:00.000Z", again: true }]]);
    expect(await round("2026-09-12")).toEqual([]);
    expect(await count(db.Evidence)).toBe(2);
    expect(await round("2026-09-13")).toEqual([["cleaned_up", { code: "NORD-26-001", what: ["evidence"], evidence: 2, files: 3 }]]);
    expect(await count(db.Evidence)).toBe(0);
    expect(await round("2026-09-14")).toEqual([]);
    expect(await comingUp(db, everything, day("2026-09-14"))).toEqual([]);
    expect(await plan()).toMatchObject({ what: [], dueAt: null, done: ["evidence"] });
  });

  it("deletes nothing at once when it is turned on for engagements that are years old", async () => {
    await organisation(1, "evidence", "comments", "activity");
    const [[action, said] = []] = await round("2030-01-01");
    expect([action, said]).toEqual(["announced_clean_up", { code: "NORD-26-001", what: ["evidence", "comments", "activity"], due: "2030-01-31T10:00:00.000Z" }]);
    // The worker was off for a year: the reminder comes first all the same.
    expect((await round("2031-01-01"))[0]).toMatchObject(["announced_clean_up", { due: "2031-01-08T10:00:00.000Z", again: true }]);
    expect(await round("2031-01-07")).toEqual([]);
    expect(await count(db.Evidence)).toBe(2);
    expect((await round("2031-01-08"))[0]).toMatchObject(["cleaned_up", { evidence: 2, comments: 3, notes: 2, versions: 1 }]);
  });

  it("deletes the evidence everywhere, and nothing else", async () => {
    await organisation(6, "evidence");
    await neighbour(db, w, e);
    const before = await db.Finding.orderBy((f) => f.id.asc()).all();
    const pictures = await files();
    await until();
    expect(await count(db.InboxEvidence)).toBe(0);
    // The other engagement keeps the same picture.
    expect(await db.Evidence.select("assetId").all()).toEqual([{ assetId: e.shots[1]!.id }]);
    expect((await db.Asset.select("id").all()).map((a) => a.id).sort()).toEqual([e.inText.id, e.shots[1]!.id, e.report.id].sort());
    expect(await files()).toBe(pictures - 2);
    const version = there(await db.ReportVersion.first());
    expect(version.data).toEqual({ findings: [{ title: e.secret, evidence: [] }], activity: { entries: [{ command: e.secret }], more: 0 } });
    expect(version.pdfAssetId).toBe(e.report.id);
    expect(await db.Finding.where({ engagementId: e.id }).orderBy((f) => f.id.asc()).all()).toEqual(before.filter((f) => f.engagementId === e.id));
    expect(await count(db.Comment)).toBe(3);
    expect(await count(db.RemovedFile)).toBe(0);
  });

  it("deletes comments, notes and earlier versions, and the details in the audit log", async () => {
    await organisation(6, "comments", "activity");
    const said = await until();
    expect(said[0]).toMatchObject(["cleaned_up", { what: ["comments", "activity"], comments: 3, notes: 2, versions: 1, events: 3 }]);
    expect([await count(db.Comment), await count(db.CommentThread), await count(db.EngagementNote), await count(db.FindingVersion)]).toEqual([0, 0, 0, 0]);
    expect(await db.ActivityEvent.first({ action: "created_finding" })).toMatchObject({ actorId: w.kari.id, metadata: {}, findingId: null });
    expect(await count(db.Evidence)).toBe(2);
    expect(await count(db.Finding)).toBe(3);
  });

  it("deletes the activity log, also from the reports that show it", async () => {
    await organisation(6, "log");
    expect((await until())[0]).toMatchObject(["cleaned_up", { what: ["log"], log: 1 }]);
    expect(await count(db.LogEntry)).toBe(0);
    expect((there(await db.ReportVersion.first())).data).toEqual({ findings: [{ title: e.secret, evidence: [{ assetId: e.replaced.id }] }] });
    expect([await count(db.EngagementNote), await count(db.TestRequest), await count(db.Evidence)]).toEqual([2, 1, 2]);
  });

  describe("the whole engagement", () => {
    it("goes with everything, and leaves a line that says how much", async () => {
      await organisation(6, "engagement", "evidence");
      const other = await neighbour(db, w, e);
      const said = await until();
      expect(said).toEqual([["cleaned_up", expect.objectContaining({ code: "NORD-26-001", title: "Portal test", what: ["engagement"], findings: 3, evidence: 2, comments: 3, reports: 1 })]]);
      expect((await db.Engagement.all()).map((x) => x.code)).toEqual(["NORD-26-002"]);
      expect(await count(db.Finding.where((f) => f.engagementId.neq(other.id)))).toBe(0);
      expect(await count(db.InboxItem)).toBe(0);
      expect(await count(db.PluginStore)).toBe(0);
      expect(await db.PluginDocument.all()).toMatchObject([{ customerId: w.customer.id, title: "Customer diagram" }]);
      expect(await count(db.PluginDocumentRevision)).toBe(0);
      expect(await count(db.TestRequest)).toBe(0);
      expect(await count(db.Job)).toBe(0);
      // Only the evidence that the other engagement has too.
      expect((await db.Asset.all()).map((a) => a.id)).toEqual([e.shots[1]!.id]);
      expect(await files()).toBe(1);
      expect(JSON.stringify(await db.ActivityEvent.all())).not.toContain(e.secret);
    });

    it("waits while a finding is open, and says so", async () => {
      await organisation(6, "engagement");
      there(await db.Finding.where({ id: e.first.id }).updateFirst({ status: "in_progress" }));
      expect(await until()).toEqual([]);
      expect(await plan()).toMatchObject({ waits: "1 finding is still open." });
      expect((await comingUp(db, everything, day("2026-09-20")))[0]).toMatchObject({ waits: "1 finding is still open." });
      there(await db.Finding.where({ id: e.first.id }).updateFirst({ status: "resolved" }));
      expect(await round("2026-09-21")).toHaveLength(1);
      expect(await count(db.Engagement)).toBe(0);
    });

    it("goes when it is locked away too, with its file, and nothing else of it does", async () => {
      await organisation(6, "evidence", "comments");
      const passphrase = await newLock(db, { engagementId: e.id, userId: w.kari.id, reason: "" });
      await confirmLock(db, { engagementId: e.id, userId: w.kari.id, passphrase });
      await lockAway(e.id);
      expect(await until()).toEqual([]);
      expect(await files()).toBe(1);
      await organisation(6, "engagement");
      await round("2026-10-01");
      await round("2026-10-25");
      expect(await round("2026-11-02")).toEqual([["cleaned_up", expect.objectContaining({ findings: 3, files: 5 })]]);
      expect(await count(db.Engagement)).toBe(0);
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
      expect(await count(db.Evidence)).toBe(2);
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
      there(await db.Engagement.where({ id: e.id }).updateFirst({ keepUntil: day("2027-06-01"), keepReason: "A dispute" }));
      expect(await round("2026-09-20")).toEqual([]);
      expect(await plan()).toMatchObject({ dueAt: null });
      expect(await round("2027-05-05")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["evidence"], due: "2027-06-04T10:00:00.000Z" }]]);
      there(await db.Engagement.where({ id: e.id }).updateFirst({ status: "reporting" }));
      expect(await round("2027-07-01")).toEqual([]);
      there(await db.Engagement.where({ id: e.id }).updateFirst({ status: "delivered", deliveredAt: day("2027-07-02") }));
      expect(await round("2027-07-03")).toEqual([]);
      expect(await plan()).toMatchObject({ dueAt: null });
    });

    it("deletes what came with a new delivery after its time", async () => {
      await organisation(6, "evidence");
      await until();
      await db.Evidence.create({ findingId: e.first.id, kind: "text", body: "new" });
      expect(await round("2030-01-01")).toEqual([]);
      there(await db.Engagement.where({ id: e.id }).updateFirst({ deliveredAt: day("2030-01-01") }));
      expect((await round("2030-08-01"))[0]).toMatchObject(["announced_clean_up", { what: ["evidence"] }]);
    });

    it("waits for the PDF of a delivered report: until then only the evidence shows what was in it", async () => {
      await organisation(6, "evidence");
      await db.ReportVersion.where(all()).updateAndCount({ pdfAssetId: null });
      expect(await until()).toEqual([]);
      expect(await plan()).toMatchObject({ waits: expect.stringContaining("PDF") });
      expect(await count(db.Evidence)).toBe(2);
    });
  });

  it("only reminds of locking away when that is all there is to do, and does it once", async () => {
    await organisation(6, "remind");
    expect(await round("2026-08-20")).toEqual([]);
    expect(await round("2026-09-20")).toEqual([["announced_clean_up", { code: "NORD-26-001", what: ["remind"] }]]);
    expect(await round("2026-09-21")).toEqual([]);
    expect(await plan()).toMatchObject({ dueAt: null, done: ["remind"] });
    expect(await count(db.Evidence)).toBe(2);
  });
});
