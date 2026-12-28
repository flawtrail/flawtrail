import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, getPrisma, hasLight, keepLight, readAssetFile, storeAsset, type Job } from "@flawtrail/db";
import { TABLES, askToUnlock, confirmLock, deleteRemovedFiles, keyOf, lockAgain, lockAway, lookAfterLocks, newLock, unlockAgain, type LockOptions, type Step, type UnlockJob } from "@flawtrail/db/lock";
import { migrate } from "../../../packages/db/src/setup/migrate";
import { migrationSql, migrations } from "../../../packages/db/src/setup/migration-files";
import { claimJob, completeJob, failJob } from "../src/queue";
import { runLock, runUnlock } from "../src/locks";
import { fullEngagement, neighbour, people, picture, type Full, type People } from "./full-engagement";

// Locking an engagement away and unlocking it, against a real PostgreSQL in a database of
// its own: everything comes back as it was, nothing readable stays meanwhile, and it can be
// stopped at every step without losing anything or having it twice.

const testDb = process.env.TEST_DATABASE_URL;
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

describe.skipIf(!testDb)("an engagement", () => {
  const url = new URL(testDb ?? "postgresql://x/x");
  const NAME = `${decodeURIComponent(url.pathname.slice(1))}_lock`;
  const admin = async (sql: string) => {
    const db = new Client({ connectionString: testDb });
    await db.connect();
    await db.query(sql).finally(() => db.end());
  };
  const sql = async <T extends object>(text: string, values: unknown[] = []): Promise<T[]> => {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    return (await db.query<T>(text, values).finally(() => db.end())).rows;
  };
  const p = () => getPrisma();
  let uploads: string;
  let w: People;
  let e: Full;
  const quiet = () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  };

  beforeAll(async () => {
    process.env.SECRETS_KEY = "a-key-for-tests-only-of-more-than-32-characters";
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "lock-uploads-"));
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${NAME}"`);
    url.pathname = `/${NAME}`;
    process.env.DATABASE_URL = url.href;
    quiet();
    await migrate();
  });
  afterAll(async () => {
    await getPrisma().$disconnect();
    await admin(`DROP DATABASE IF EXISTS "${NAME}" WITH (FORCE)`);
    await rm(uploads, { recursive: true, force: true });
  });
  beforeEach(async () => {
    quiet();
    const tables = await sql<{ t: string }>(`SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
    await sql(`TRUNCATE ${tables.map((r) => r.t).join(", ")}`);
    await rm(uploads, { recursive: true, force: true });
    w = await people(p());
    e = await fullEngagement(p(), w);
  });
  afterEach(() => vi.restoreAllMocks());

  // ── Looking at everything there is ──

  /** Every row of every table, apart from what locking itself writes down. */
  async function everything(): Promise<Record<string, unknown[]>> {
    const own = ["EngagementLock", "LockedFinding", "RemovedFile", "LightCopy", "Job", "ReportLink", "_prisma_migrations"];
    const names = (await sql<{ t: string }>(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).map((r) => r.t).filter((t) => !own.includes(t));
    const all: Record<string, unknown[]> = {};
    for (const t of names) {
      const rows = await sql<{ r: Record<string, unknown> }>(`SELECT to_jsonb(x) AS r FROM "${t}" x ORDER BY to_jsonb(x)::text COLLATE "C"`);
      all[t] = rows.map((r) => r.r).filter((r) => (t === "ActivityEvent" ? !String(r.action).includes("lock") : t === "Asset" ? r.kind !== "locked" : true));
    }
    return all;
  }
  /** What is in the storage, and what each file has in it. */
  async function files(): Promise<Record<string, string>> {
    const found = await readdir(uploads, { recursive: true, withFileTypes: true }).catch(() => []);
    const paths = found.filter((f) => f.isFile()).map((f) => relative(uploads, join(f.parentPath, f.name)).replaceAll("\\", "/"));
    return Object.fromEntries(await Promise.all(paths.sort().filter((x) => !x.startsWith("locked/")).map(async (x) => [x, createHash("sha256").update(await readAssetFile(x)).digest("hex")] as const)));
  }
  const lockedFiles = async () => (await readdir(join(uploads, "locked"), { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).length;
  /** Tables in which this text can be read anywhere, binary columns included. */
  async function found(text: string): Promise<string[]> {
    const names = (await sql<{ t: string }>(`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)).map((r) => r.t);
    const each = names.map((t) => `SELECT '${t}' AS t WHERE EXISTS (SELECT 1 FROM "${t}" x WHERE strpos(x::text, $1) > 0 OR strpos(x::text, $2) > 0)`);
    return (await sql<{ t: string }>(each.join(" UNION ALL "), [text, Buffer.from(text).toString("hex")])).map((r) => r.t);
  }
  const state = async (id = e.id) => (await p().engagement.findUniqueOrThrow({ where: { id } })).lock;

  // ── Doing it ──

  async function prepare(id = e.id): Promise<string> {
    const passphrase = await newLock(p(), { engagementId: id, userId: w.kari.id, reason: "Two years old" });
    expect(await confirmLock(p(), { engagementId: id, userId: w.kari.id, passphrase })).toBe(true);
    return passphrase;
  }
  async function open(passphrase: string, reading: boolean, o: LockOptions = {}, id = e.id) {
    expect(await askToUnlock(p(), { engagementId: id, userId: w.kari.id, passphrase, reading })).toBe(true);
    return reopen(o, id);
  }
  /** What the worker does with the job that is there. */
  async function reopen(o: LockOptions = {}, id = e.id) {
    const job = await p().job.findFirstOrThrow({ where: { type: "unlock" }, orderBy: { createdAt: "desc" } });
    const u = job.payload as unknown as UnlockJob;
    return unlockAgain({ engagementId: id, key: keyOf(u)!, reading: u.reading, by: u.by, jobId: job.id }, o);
  }

  // ── The tests ──

  it("has something in every table that can be locked away, or this proves nothing", async () => {
    const empty = [];
    for (const [t, fate] of Object.entries(TABLES)) if ("rows" in fate && !(await sql(`SELECT 1 FROM "${t}" WHERE ${fate.rows.replaceAll(":id", `'${e.id}'`)} LIMIT 1`)).length) empty.push(t);
    expect(empty).toEqual([]);
    const plain = [];
    for (const [t, fate] of Object.entries(TABLES)) {
      if (fate.fate !== "file" && fate.fate !== "cut") continue;
      const cols = (await sql<{ c: string }>(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'YES'`, [t])).map((r) => r.c);
      for (const c of cols) if (!(await sql(`SELECT 1 FROM "${t}" WHERE "${c}" IS NOT NULL LIMIT 1`)).length) plain.push(`${t}.${c}`);
    }
    // Set by locking and deleting themselves, or about something else.
    expect(plain.filter((c) => !["Engagement.keepUntil", "Engagement.earlierId", "TestRequest.earlierId", "Engagement.closedAt", "Engagement.vendorId", "PluginStore.expiresAt", "Asset.width", "Asset.height", "CommentThread.resolvedAt", "CommentThread.resolvedById", "Comment.sharedAt", "InboxItem.cvssScore", "Email.error", "ActivityEvent.tokenId"].includes(c))).toEqual([]);
  });

  it("comes back exactly as it was, and can't be read anywhere until then", async () => {
    await neighbour(p(), w, e);
    const before = await everything();
    const uploaded = await files();
    expect((await found(e.secret)).length).toBeGreaterThan(20);

    const passphrase = await prepare();
    expect(await found(passphrase)).toEqual([]);
    const { contents } = await lockAway(e.id, { partBytes: 1_000_000 });
    expect(contents).toMatchObject({ findings: 3, evidence: 2, comments: 3, notes: 2, log: 1, versions: 1, reports: 1, files: 5, missing: 0 });
    expect(await state()).toBe("locked");

    // Not a word of it, and not a file, except what another engagement has too.
    expect(await found(e.secret)).toEqual([]);
    const left = await files();
    expect(Object.keys(left).sort()).toEqual([e.inText.path, e.shots[1]!.path].sort());
    expect(await lockedFiles()).toBeGreaterThan(2);
    for (const f of await p().asset.findMany({ where: { kind: "locked" } })) expect((await readAssetFile(f.path)).includes(e.secret)).toBe(false);
    expect(await p().removedFile.count()).toBe(0);

    // What stays: enough to count, and who did something when.
    const row = await p().engagement.findUniqueOrThrow({ where: { id: e.id }, include: { members: true, systems: true, lockedFindings: { orderBy: { number: "asc" } } } });
    expect(row).toMatchObject({ code: "NORD-26-001", title: "Portal test", summary: "", subtitle: "", fields: {}, reportYjs: null, letter: null, deliveredAt: e.deliveredAt });
    expect([row.members.length, row.systems.length]).toEqual([2, 1]);
    expect(row.lockedFindings.map((f) => [f.id, f.number, f.severity, f.status])).toEqual([[e.first.id, 1, "high", "resolved"], [e.second.id, 2, "low", "false_positive"], [e.third.id, null, "medium", null]]);
    expect(row.lockedFindings[0]).toMatchObject({ fixerIds: [w.siri.id], groupIds: [w.group.id], releasedAt: e.first.releasedAt, dueAt: e.first.dueAt, resolvedAt: e.first.resolvedAt, systemId: w.system.id });
    expect(await p().activityEvent.findFirst({ where: { action: "created_finding" } })).toMatchObject({ actorId: w.kari.id, entityId: e.first.id, findingId: null, metadata: {}, ip: "192.0.2.7" });

    await open(passphrase, false);
    expect(await state()).toBe("");
    expect(await everything()).toEqual(before);
    expect(await files()).toEqual(uploaded);
    expect(await lockedFiles()).toBe(0);
    expect(await p().engagementLock.count()).toBe(0);
    expect(await p().lockedFinding.count()).toBe(0);
    expect(await p().removedFile.count()).toBe(0);
    // A link to the report would work again long after everybody forgot it.
    expect(await p().reportLink.count()).toBe(0);
    // The job has no key any more.
    expect(JSON.stringify(await p().job.findMany())).not.toContain("enc:v1:");
    const log = await p().activityEvent.findMany({ where: { action: { in: ["locked_engagement", "unlocked_engagement"] } }, orderBy: { createdAt: "asc" } });
    expect(log.map((a) => [a.action, a.actorId, a.engagementId])).toEqual([["locked_engagement", w.kari.id, e.id], ["unlocked_engagement", w.kari.id, e.id]]);
    expect(log[0]!.metadata).toMatchObject({ code: "NORD-26-001", findings: 3 });
  });

  it("can be locked again after that, with another passphrase", async () => {
    const before = await everything();
    const first = await prepare();
    await lockAway(e.id);
    await open(first, false);
    const second = await prepare();
    expect(second).not.toBe(first);
    await lockAway(e.id);
    expect(await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase: first, reading: false })).toBe(false);
    await open(second, false);
    expect(await everything()).toEqual(before);
  });

  describe("stopped while it is locked away", () => {
    /** Stops at the nth time it comes by this step, as if the worker had been switched off there. */
    const stopAt = (step: Step, nth = 1): LockOptions => {
      let n = 0;
      return {
        partBytes: 1_000_000,
        at(s) {
          if (s === step && ++n === nth) throw new Error("switched off");
        },
      };
    };

    it.each([
      ["stored part", 1, "locking"],
      ["stored part", 3, "locking"],
      ["written", 1, "locking"],
      ["checked", 1, "locking"],
      ["deleting", 1, "locking"],
      ["deleted", 1, "locked"],
      ["removed file", 1, "locked"],
      ["removed file", 3, "locked"],
    ] as [Step, number, string][])("at \"%s\" (%i) loses nothing and goes on", async (step, nth, then) => {
      const before = await everything();
      const uploaded = await files();
      const passphrase = await prepare();
      await expect(lockAway(e.id, stopAt(step, nth))).rejects.toThrow("switched off");
      expect(await state()).toBe(then);
      if (then === "locking") {
        // Everything is still there, whatever was written already.
        const now = await everything();
        expect({ ...now, Engagement: [] }).toEqual({ ...before, Engagement: [] });
        expect(await files()).toEqual(uploaded);
      } else {
        expect(await found(e.secret)).toEqual([]);
        expect(await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } })).toMatchObject({ error: "" });
      }

      await lockAway(e.id, { partBytes: 1_000_000 });
      expect(await state()).toBe("locked");
      expect(await files()).toEqual({});
      expect(await p().removedFile.count()).toBe(0);
      // One file, and nothing left of the attempt before.
      const { parts } = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
      expect((await p().asset.findMany({ where: { kind: "locked" } })).map((a) => a.id).sort()).toEqual([...parts].sort());
      expect(await lockedFiles()).toBe(new Set(parts).size);
      expect(await p().activityEvent.count({ where: { action: "locked_engagement" } })).toBe(1);

      await open(passphrase, false);
      expect(await everything()).toEqual(before);
      expect(await files()).toEqual(uploaded);
    });

    it("by the database going away in the middle of deleting, nothing is gone", async () => {
      const before = await everything();
      const passphrase = await prepare();
      const gone = lockAway(e.id, { at: async (s) => void (s === "deleting" && (await sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'flawtrail lock' AND datname = current_database()`))) });
      await expect(gone).rejects.toThrow();
      expect(await state()).toBe("locking");
      expect({ ...(await everything()), Engagement: [] }).toEqual({ ...before, Engagement: [] });
      await lockAway(e.id);
      await open(passphrase, false);
      expect(await everything()).toEqual(before);
    });

    it.each([
      ["put file", 1, "unlocking"],
      ["put file", 3, "unlocking"],
      ["files are back", 1, "unlocking"],
      ["opening", 1, "unlocking"],
      ["opened", 1, ""],
      ["removed file", 1, ""],
    ] as [Step, number, string][])("and then while it is unlocked at \"%s\" (%i) loses nothing either", async (step, nth, then) => {
      const before = await everything();
      const uploaded = await files();
      const passphrase = await prepare();
      await lockAway(e.id, { partBytes: 1_000_000 });
      expect(await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false })).toBe(true);
      const [job] = await p().job.findMany({ where: { type: "unlock" } });
      await expect(reopen(stopAt(step, nth))).rejects.toThrow("switched off");
      expect(await state()).toBe(then);
      if (then) {
        expect(await found(e.secret)).toEqual([]);
        // When nobody ever comes back to it, no file stays readable.
        await deleteRemovedFiles();
        expect(await files()).toEqual({});
        expect(decryptSecret((job!.payload as { key: string }).key)).toBeTruthy();
        await reopen();
      } else await deleteRemovedFiles();
      expect(await everything()).toEqual(before);
      expect(await files()).toEqual(uploaded);
      expect(await lockedFiles()).toBe(0);
      expect(await p().activityEvent.count({ where: { action: "unlocked_engagement" } })).toBe(1);
    });
  });

  describe("that doesn't stand still", () => {
    it("is written once more when somebody's change arrives late, and has it", async () => {
      const passphrase = await prepare();
      let times = 0;
      await lockAway(e.id, {
        at: async (s) => {
          if (s !== "checked" || times++) return;
          await p().comment.updateMany({ where: { body: { contains: e.secret } }, data: { body: "changed at the last moment" } });
          await p().engagementNote.create({ data: { engagementId: e.id, body: "written at the last moment" } });
          await storeAsset(picture(), { kind: "image", userId: w.kari.id, engagementId: e.id });
        },
      });
      expect(times).toBe(2);
      const uploadsThen = await p().asset.count({ where: { kind: { not: "locked" } } });
      expect(uploadsThen).toBe(0);
      await open(passphrase, false);
      expect((await p().comment.findMany()).map((c) => c.body)).toEqual(Array(3).fill("changed at the last moment"));
      expect(await p().engagementNote.count({ where: { body: "written at the last moment" } })).toBe(1);
      expect(await p().asset.count({ where: { kind: "image" } })).toBe(2);
    });

    it("isn't touched when it keeps changing", async () => {
      await prepare();
      const at = async (s: Step) => void (s === "checked" && (await p().finding.update({ where: { id: e.first.id }, data: { title: randomBytes(4).toString("hex") } })));
      await expect(lockAway(e.id, { at })).rejects.toThrow("keeps changing");
      expect(await state()).toBe("locking");
      expect(await p().finding.count()).toBe(3);
    });

    it("waits for a PDF that is being made", async () => {
      await prepare();
      await p().job.create({ data: { type: "pdf", status: "running", payload: { engagementId: e.id } } });
      await expect(lockAway(e.id)).rejects.toMatchObject({ message: expect.stringContaining("being generated right now"), again: true });
      expect(await p().finding.count()).toBe(3);
    });

    it("takes nothing new once it is locked, also from a request that was on its way", async () => {
      await prepare();
      await lockAway(e.id);
      const locked = /locked away/;
      await expect(p().finding.create({ data: { engagementId: e.id, title: "late" } })).rejects.toThrow(locked);
      await expect(p().engagementNote.create({ data: { engagementId: e.id, body: "late" } })).rejects.toThrow(locked);
      await expect(p().commentThread.create({ data: { engagementId: e.id, createdById: w.kari.id } })).rejects.toThrow(locked);
      await expect(storeAsset(picture(), { kind: "image", userId: w.kari.id, engagementId: e.id })).rejects.toThrow(locked);
      await expect(p().engagement.update({ where: { id: e.id }, data: { summary: "late" } })).rejects.toThrow(/Engagement_locked_is_empty/);
      await expect(p().engagement.update({ where: { id: e.id }, data: { reportYjs: randomBytes(5) } })).rejects.toThrow(/Engagement_locked_is_empty/);
      // Every table in the file that says itself which engagement it is of has the trigger.
      const guarded = (await sql<{ t: string }>(`SELECT DISTINCT tgrelid::regclass::text AS t FROM pg_trigger WHERE tgname LIKE '%_not_locked'`)).map((r) => r.t.replaceAll('"', ""));
      const need = Object.entries(TABLES).filter(([t, f]) => f.fate === "file" && f.points?.includes("engagementId") && !["Retest", "Email"].includes(t)).map(([t]) => t);
      expect(guarded.sort()).toEqual(need.sort());
    });
  });

  describe("whose files aren't as they should be", () => {
    const damage = async (path: string) => {
      const file = join(uploads, path);
      const data = await readFile(file);
      data[Math.floor(data.length / 2)]! ^= 1;
      await writeFile(file, data);
    };

    it("isn't locked away when a part didn't arrive as it was written", async () => {
      const before = await everything();
      await prepare();
      const at = async (s: Step) => {
        if (s === "written") await damage((await p().asset.findFirstOrThrow({ where: { kind: "locked" } })).path);
      };
      await expect(lockAway(e.id, { at })).rejects.toThrow("can't be read from storage");
      expect({ ...(await everything()), Engagement: [] }).toEqual({ ...before, Engagement: [] });
    });

    it("isn't locked away when an upload can't be opened: that would lose it for good", async () => {
      await damage(e.shots[0]!.path);
      await prepare();
      await expect(lockAway(e.id)).rejects.toMatchObject({ message: expect.stringContaining("SECRETS_KEY"), again: false });
      expect(await p().finding.count()).toBe(3);
    });

    it("is locked away without an upload that was lost before, and counts it", async () => {
      await rm(join(uploads, e.shots[0]!.path));
      const before = await everything();
      const passphrase = await prepare();
      expect((await lockAway(e.id)).contents).toMatchObject({ files: 4, missing: 1 });
      await open(passphrase, false);
      expect(await everything()).toEqual(before);
    });

    it("stays locked, whole, when a part of the file is damaged later", async () => {
      const passphrase = await prepare();
      await lockAway(e.id, { partBytes: 1_000_000 });
      const { parts } = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
      const last = await p().asset.findUniqueOrThrow({ where: { id: parts.at(-1)! } });
      await damage(last.path);
      await expect(open(passphrase, false)).rejects.toThrow("Ask your server administrator to look for it in a backup.");
      expect(await state()).toBe("unlocking");
      expect(await p().finding.count()).toBe(0);
      expect(await p().asset.count({ where: { kind: "locked" } })).toBe(parts.length);
      await deleteRemovedFiles();
      expect(await files()).toEqual({});
    });
  });

  describe("opened for reading", () => {
    it("is locked again after a day without anybody's passphrase, with what happened meanwhile", async () => {
      const passphrase = await prepare();
      const before = await everything();
      await lockAway(e.id);
      const old = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
      await open(passphrase, true);
      expect(await state()).toBe("reading");
      const { readUntil } = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
      expect(readUntil!.getTime() - Date.now()).toBeGreaterThan(23 * 3_600_000);
      expect({ ...(await everything()), Engagement: [] }).toEqual({ ...before, Engagement: [] });
      await p().activityEvent.create({ data: { actorId: w.ola.id, action: "exported_findings", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { note: "meanwhile" } } });

      await lookAfterLocks();
      expect(await state()).toBe("reading");
      await lookAfterLocks(new Date(Date.now() + 25 * 3_600_000));
      expect(await state()).toBe("locking");
      const job = await p().job.findFirstOrThrow({ where: { type: "lock", status: "queued" }, orderBy: { createdAt: "desc" } });
      expect(job.payload).toEqual({ engagementId: e.id });
      await lockAway(e.id);
      expect(await found(e.secret)).toEqual([]);
      const now = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
      expect(now.publicKey).toBe(old.publicKey);
      expect(now.readUntil).toBeNull();
      expect(await p().asset.count({ where: { id: { in: old.parts } } })).toBe(0);
      expect(await lockedFiles()).toBe(now.parts.length);

      await open(passphrase, false);
      expect(await p().activityEvent.findFirst({ where: { action: "exported_findings" } })).toMatchObject({ metadata: { note: "meanwhile" } });
      expect((await everything()).Finding).toEqual(before.Finding);
    });

    it("stays open for good with the passphrase, and the locked file goes", async () => {
      const before = await everything();
      const passphrase = await prepare();
      await lockAway(e.id);
      await open(passphrase, true);
      expect(await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase: "wrong", reading: false })).toBe(false);
      expect(await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false })).toBe(true);
      expect(await state()).toBe("");
      await deleteRemovedFiles();
      expect(await lockedFiles()).toBe(0);
      expect(await everything()).toEqual(before);
    });

    it("is locked again at once when somebody says so", async () => {
      const passphrase = await prepare();
      await lockAway(e.id);
      expect(await lockAgain(p(), e.id)).toBe(false);
      await open(passphrase, true);
      expect(await lockAgain(p(), e.id)).toBe(true);
      await lockAway(e.id);
      expect(await state()).toBe("locked");
    });
  });

  describe("when things changed while it was away", () => {
    it("comes back without what was deleted, and says how much that is", async () => {
      const other = await neighbour(p(), w, e);
      const passphrase = await prepare();
      await lockAway(e.id);
      expect(await p().finding.findUniqueOrThrow({ where: { id: other.finding.id } })).toMatchObject({ duplicateOfId: null });
      await p().group.delete({ where: { id: w.group.id } });
      await p().findingTemplate.delete({ where: { id: w.template.id } });
      await p().checklistTemplate.delete({ where: { id: w.checklist.id } });
      await p().plugin.delete({ where: { id: w.plugin.id } });
      // Nobody can delete an account in the app, but the database can.
      await p().user.delete({ where: { id: w.siri.id } });
      await p().engagementMember.deleteMany({ where: { engagementId: e.id, userId: w.ola.id } });
      // The agent reported the same thing again.
      const again = await p().inboxItem.create({ data: { title: "Again", reporterId: w.agent.id, fingerprint: e.secret } });
      await p().system.update({ where: { id: w.system.id }, data: { archived: true, name: "Renamed" } });

      await open(passphrase, false);
      expect(await p().finding.findUniqueOrThrow({ where: { id: e.first.id }, include: { fixers: true, fixerGroups: true } })).toMatchObject({ title: e.first.title, templateId: null, assigneeId: w.ola.id, fixers: [], fixerGroups: [], systemId: w.system.id });
      expect(await p().engagementChecklist.findFirst()).toMatchObject({ templateId: null });
      expect(await p().comment.count()).toBe(3);
      expect((await p().comment.findMany({ where: { authorId: w.kari.id } })).length).toBe(3);
      expect(await p().retest.findFirst({ where: { findingId: e.first.id } })).toMatchObject({ requestedById: null, testerId: w.ola.id });
      expect(await p().inboxItem.findUnique({ where: { id: e.item.id } })).toMatchObject({ title: e.secret, fingerprint: null });
      expect(await p().inboxItem.findUnique({ where: { id: again.id } })).toMatchObject({ fingerprint: e.secret });
      // Who tests it is what somebody decided meanwhile.
      expect(await p().engagementMember.count({ where: { engagementId: e.id } })).toBe(1);
      expect(await p().finding.findUniqueOrThrow({ where: { id: other.finding.id } })).toMatchObject({ duplicateOfId: e.second.id });
      const log = await p().activityEvent.findFirstOrThrow({ where: { action: "unlocked_engagement" } });
      expect(log.metadata).toMatchObject({ leftOut: 6, standIn: 2 });
    });

    it("takes a finding elsewhere that points at something else by now as it is", async () => {
      const other = await neighbour(p(), w, e);
      const passphrase = await prepare();
      await lockAway(e.id);
      const newer = await p().finding.create({ data: { engagementId: other.id, number: 3, title: "Newer" } });
      await p().finding.update({ where: { id: other.finding.id }, data: { duplicateOfId: newer.id } });
      await open(passphrase, false);
      expect(await p().finding.findUniqueOrThrow({ where: { id: other.finding.id } })).toMatchObject({ duplicateOfId: newer.id });
    });

    it("takes the light copies of its pictures along, and gets new ones", async () => {
      const large = e.shots[1]!;
      expect(await keepLight(p(), large.path, picture(1000))).toBe(true);
      expect(Object.keys(await files()).filter((f) => f.endsWith(".light"))).toHaveLength(1);
      const passphrase = await prepare();
      const { contents } = await lockAway(e.id);
      expect(contents).toMatchObject({ files: 5, missing: 0 });
      expect([await files(), await p().lightCopy.count()]).toEqual([{}, 0]);
      await open(passphrase, false);
      expect(await hasLight(large)).toBe(false);
      expect(await p().lightCopy.findMany()).toMatchObject([{ path: large.path, status: "waiting" }]);
    });

    it("comes back whole after the other engagement with the same picture was deleted", async () => {
      const other = await neighbour(p(), w, e);
      const passphrase = await prepare();
      await lockAway(e.id);
      await p().engagement.delete({ where: { id: other.id } });
      await p().asset.deleteMany({ where: { id: { in: [e.inText.id, e.shots[1]!.id] } } });
      await rm(join(uploads, e.shots[1]!.path));
      await rm(join(uploads, e.inText.path));
      await open(passphrase, false);
      expect((await readAssetFile(e.shots[1]!.path)).length).toBeGreaterThan(3_000_000);
      expect((await readAssetFile(e.inText.path)).length).toBeGreaterThan(400);
      expect(await p().evidence.count({ where: { assetId: e.shots[1]!.id } })).toBe(1);
    });

    // Last in here: it changes the tables, and puts them back as they were.
    it("comes back into the tables of a newer version", async () => {
      const before = await p().finding.findMany({ orderBy: { id: "asc" } });
      const passphrase = await prepare();
      await lockAway(e.id);

      const name = "29990101000000_later";
      const later = `
        ALTER TABLE "Finding" RENAME COLUMN "owasp" TO "category";
        ALTER TABLE "Finding" ADD COLUMN "urgency" TEXT NOT NULL DEFAULT 'none';
        UPDATE "Finding" SET "urgency" = 'now' WHERE severity = 'high';
        ALTER TABLE "Comment" ADD COLUMN "editorId" TEXT;
        UPDATE "Comment" SET "editorId" = "authorId" WHERE "editedAt" IS NOT NULL;
        ALTER TABLE "Comment" ADD CONSTRAINT "Comment_editorId_fkey" FOREIGN KEY ("editorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE "Retest" DROP CONSTRAINT "Retest_testerId_fkey";
        ALTER TABLE "Retest" DROP COLUMN "requestNote";`;
      const known = { names: [...migrations(), name], sql: (n: string) => (n === name ? later : migrationSql(n)) };
      await expect(askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false })).resolves.toBe(true);
      // While the update is half done, it waits.
      await expect(reopen({ known })).rejects.toMatchObject({ again: true, message: expect.stringContaining("being updated") });
      await sql(later);
      await sql(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at) VALUES ('later', 'x', $1, now())`, [name]);
      try {
        await reopen({ known });
        const rows = await sql<{ id: string; title: string; category: string; urgency: string }>(`SELECT id, title, category, urgency FROM "Finding" ORDER BY id COLLATE "C"`);
        expect(rows).toEqual(before.map((f) => ({ id: f.id, title: f.title, category: f.owasp, urgency: f.severity === "high" ? "now" : "none" })).sort((a, b) => (a.id < b.id ? -1 : 1)));
        expect(await sql(`SELECT count("editorId")::int AS n FROM "Comment"`)).toEqual([{ n: 1 }]);

        // And the other way round: an older version can't open what a newer one locked.
        await prepare();
        await lockAway(e.id, { known });
        const row = await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } });
        expect(row.parts.length).toBe(1);
        await sql(`DELETE FROM "_prisma_migrations" WHERE id = 'later'`);
      } finally {
        await sql(`DELETE FROM "_prisma_migrations" WHERE id = 'later'`);
        await sql(`ALTER TABLE "Finding" RENAME COLUMN "category" TO "owasp"; ALTER TABLE "Finding" DROP COLUMN "urgency"; ALTER TABLE "Comment" DROP COLUMN "editorId"; ALTER TABLE "Retest" ADD COLUMN "requestNote" TEXT NOT NULL DEFAULT ''`);
        await sql(`ALTER TABLE "Retest" ADD CONSTRAINT "Retest_testerId_fkey" FOREIGN KEY ("testerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE`);
      }
    });
  });

  describe("in the worker", () => {
    async function next(type: string): Promise<Job> {
      await p().job.updateMany({ where: { type, status: "queued" }, data: { runAfter: new Date(0) } });
      return (await claimJob(p(), "w1", [type]))!;
    }
    const run = async (type: "lock" | "unlock", o: LockOptions = {}) => {
      const job = await next(type);
      const result = await (type === "lock" ? runLock(p(), job, o) : runUnlock(p(), job, o)).then(
        (value) => ({ value }),
        (error: Error) => ({ error: error.message }),
      );
      if ("value" in result) await completeJob(p(), job, result.value);
      else await failJob(p(), job, result.error);
      return result;
    };

    it("starts ten seconds after the passphrase was typed back, and does it once", async () => {
      const passphrase = await prepare();
      const job = await p().job.findFirstOrThrow({ where: { type: "lock" } });
      expect(job.runAfter.getTime() - Date.now()).toBeGreaterThan(5000);
      expect(await claimJob(p(), "w1", ["lock"])).toBeNull();
      expect(await run("lock")).toEqual({ value: { locked: true } });
      await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false });
      expect(await run("unlock")).toEqual({ value: { unlocked: true } });
      expect(await p().finding.count()).toBe(3);
    });

    it("gives up after the last attempt, and leaves the engagement as it was", async () => {
      const before = await everything();
      await prepare();
      const broken: LockOptions = { at: () => Promise.reject(new Error("the disk is full: findme")) };
      for (let i = 1; i <= 3; i++) expect(await run("lock", broken)).toEqual({ error: "Something went wrong. The worker's log has the details." });
      expect(await state()).toBe("locking");
      expect(await run("lock", broken)).toEqual({ value: { error: "Something went wrong. The worker's log has the details." } });
      expect(await state()).toBe("");
      expect(await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } })).toMatchObject({ error: expect.stringContaining("went wrong"), confirmedAt: null });
      expect((await p().activityEvent.findMany({ where: { action: "lock_failed" } })).map((a) => a.metadata)).toEqual([{ code: "NORD-26-001", reason: "Something went wrong. The worker's log has the details." }]);
      await lookAfterLocks();
      expect(await lockedFiles()).toBe(0);
      expect(await p().asset.count({ where: { kind: "locked" } })).toBe(0);
      expect(await everything()).toEqual(before);
    });

    it("doesn't try again what can't work, and keeps an engagement locked that can't be opened", async () => {
      const passphrase = await prepare();
      await run("lock");
      await p().asset.deleteMany({ where: { kind: "locked" } });
      await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false });
      expect(await run("unlock")).toMatchObject({ value: { error: expect.stringContaining("is missing") } });
      expect(await state()).toBe("locked");
      expect(JSON.stringify(await p().job.findMany({ where: { type: "unlock" } }))).not.toContain("enc:v1:");
      expect(await p().activityEvent.count({ where: { action: "unlock_failed" } })).toBe(1);
    });

    it("finds what nobody works on any more", async () => {
      const passphrase = await prepare();
      // As after a restore: jobs aren't in a backup.
      await p().job.deleteMany();
      await lookAfterLocks();
      expect(await p().job.count({ where: { type: "lock" } })).toBe(1);
      await lookAfterLocks();
      expect(await p().job.count({ where: { type: "lock" } })).toBe(1);
      expect(await run("lock")).toEqual({ value: { locked: true } });

      await askToUnlock(p(), { engagementId: e.id, userId: w.kari.id, passphrase, reading: false });
      await p().job.deleteMany();
      await lookAfterLocks();
      expect(await state()).toBe("locked");
      expect((await p().engagementLock.findUniqueOrThrow({ where: { engagementId: e.id } })).error).toContain("Enter the passphrase again");
    });

    it("forgets a passphrase that nobody typed back", async () => {
      const passphrase = await newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" });
      await lookAfterLocks();
      expect(await p().engagementLock.count()).toBe(1);
      await expect(confirmLock(p(), { engagementId: e.id, userId: w.ola.id, passphrase })).rejects.toThrow("is no longer valid");
      expect(await confirmLock(p(), { engagementId: e.id, userId: w.kari.id, passphrase: await newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" }) })).toBe(true);
      await p().engagement.update({ where: { id: e.id }, data: { lock: "" } });
      await newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" });
      await lookAfterLocks(new Date(Date.now() + 61 * 60_000));
      expect(await p().engagementLock.count()).toBe(0);
    });

    it("locks nothing that isn't delivered, and nothing twice", async () => {
      await p().engagement.update({ where: { id: e.id }, data: { status: "reporting" } });
      await expect(newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" })).rejects.toThrow("delivered");
      await p().engagement.update({ where: { id: e.id }, data: { status: "closed" } });
      await prepare();
      await expect(newLock(p(), { engagementId: e.id, userId: w.kari.id, reason: "" })).rejects.toThrow("already");
      await Promise.all([lockAway(e.id), lockAway(e.id)]);
      expect(await p().activityEvent.count({ where: { action: "locked_engagement" } })).toBe(1);
    });
  });
});
