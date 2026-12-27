import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";
import { fullEngagement, neighbour, people, type Full, type People } from "../../worker/test/full-engagement";

// Locking an engagement away and deleting after a time, as far as the web server goes: who
// may do it, and that every route about an engagement knows what it is to be locked away.
// The routes run as they are, against a real PostgreSQL in a database of its own, and are
// skipped without DATABASE_URL. What the worker does is in apps/worker/test/lock.test.ts.

await testDatabase("_locking_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

type Caught = Error & { statusCode: number; data?: unknown };
const refused = (o: { statusCode: number; statusMessage: string; data?: unknown }) => Object.assign(new Error(o.statusMessage), o);
vi.stubGlobal("createError", refused);
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
// The limits are wider while somebody develops.
vi.stubEnv("NODE_ENV", "production");

const SERVER = join(import.meta.dirname, "../server");
const API = join(SERVER, "api");
/** What Nuxt gives the routes without an import. */
const utils: Record<string, unknown> = {};
// These are used by others as soon as those are loaded.
for (const f of ["insights.ts", "customers.ts", ...(await readdir(join(SERVER, "utils")))]) {
  if (!f.endsWith(".ts")) continue;
  const all = await import(/* @vite-ignore */ join(SERVER, "utils", f));
  for (const [name, value] of Object.entries(all)) vi.stubGlobal(name, (utils[name] = value));
}

interface Ev {
  who?: Who;
  path: string;
  params: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  method: string;
  /** Who is signed in, where the server keeps it once it has looked. */
  context: { __skUser: Promise<unknown> };
}
const PEOPLE = {
  /** Leads it, with a role that may lock. */
  lead: { role: "locks", team: "lead" },
  /** Leads it, without. */
  plain: { role: "tests", team: "lead" },
  tester: { role: "locks", team: "tester" },
  /** Not on the team, and manages everything. */
  security: { role: "manages" },
  viewer: { role: "sees" },
  admin: { role: "runs" },
  owner: { role: "owns" },
  contact: { role: "follows", customer: true },
  stranger: { role: "locks" },
} as const;
type Who = keyof typeof PEOPLE;
const ROLES: Record<string, string[]> = {
  locks: ["findings.write", "findings.review", "reports.deliver", "reports.word", "engagements.lock", "comments.write", "retests.perform", "imports.run", "ai.use"],
  tests: ["findings.write", "reports.deliver"],
  manages: ["engagements.view_all", "engagements.manage", "engagements.lock", "reports.deliver", "findings.write", "findings.review", "remediation.manage", "risk.accept", "comments.write", "insights.view"],
  sees: ["engagements.view_all"],
  runs: ["settings.manage"],
  owns: ["remediation.manage", "comments.write"],
  follows: ["systems.view_all", "remediation.manage"],
};

describe.skipIf(!hasDb)("locking away, on the web server", () => {
  let prisma: PrismaClient;
  let lock: typeof import("@flawtrail/db/lock");
  let uploads: string;
  let w: People;
  let e: Full;
  const id = (who: Who) => `person-${who}`;

  const signedIn = async (who?: Who) => {
    const { accountOf, ACCOUNT } = utils as typeof import("../server/utils/auth");
    return who ? accountOf(await prisma.user.findUniqueOrThrow({ where: { id: id(who) }, select: ACCOUNT })) : null;
  };

  async function ask<T = Record<string, never>>(file: string, o: { who?: Who; params?: Record<string, string>; query?: Record<string, string>; body?: unknown } = {}): Promise<{ status: number; said: string; got: T; data: unknown }> {
    const event: Ev = { who: o.who, path: `/api/${file}`, params: { id: e.id, ...o.params }, query: o.query, body: o.body ?? {}, method: /\.(\w+)$/.exec(file)![1]!.toUpperCase(), context: { __skUser: signedIn(o.who) } };
    const handler = (await import(/* @vite-ignore */ join(API, `${file}.ts`))).default as (e: Ev) => Promise<unknown>;
    try {
      return { status: 200, said: "", got: (await handler(event)) as T, data: null };
    } catch (x) {
      if (!(x as Caught).statusCode) throw x;
      return { status: (x as Caught).statusCode, said: (x as Error).message, got: undefined as T, data: (x as Caught).data };
    }
  }
  const events = (action: string) => prisma.activityEvent.findMany({ where: { engagementId: e.id, action }, orderBy: { createdAt: "asc" } });
  const stateOf = async () => (await prisma.engagement.findUniqueOrThrow({ where: { id: e.id } })).lock;

  /** Through the dialog, and what the worker does then. */
  async function locked(reason = "Closed for two years") {
    const { got } = await ask<{ passphrase: string }>("engagements/[id]/lock/index.post", { who: "lead", body: { reason, evenOpen: 9 } });
    expect((await ask("engagements/[id]/lock/confirm.post", { who: "lead", body: { passphrase: got.passphrase } })).status).toBe(200);
    await lock.lockAway(e.id);
    expect(await stateOf()).toBe("locked");
    return got.passphrase;
  }
  async function unlocked(passphrase: string, reading: boolean) {
    expect((await ask("engagements/[id]/lock/unlock.post", { who: "lead", body: { passphrase, reading } })).status).toBe(200);
    const job = await prisma.job.findFirstOrThrow({ where: { type: "unlock" }, orderBy: { createdAt: "desc" } });
    await lock.unlockAgain({ engagementId: e.id, key: lock.keyOf(job.payload as never)!, reading, by: id("lead"), jobId: job.id });
  }

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "locking-uploads-"));
    vi.stubEnv("SECRETS_KEY", randomBytes(32).toString("base64"));
    prisma = (await import("@flawtrail/db")).getPrisma();
    lock = await import("@flawtrail/db/lock");
    const nitro = {
      ...utils,
      prisma,
      collabRooms: { changed: () => undefined, recheck: async () => undefined },
      getRouterParam: (ev: Ev, name: string) => ev.params[name],
      readBody: async (ev: Ev) => ev.body,
      readMultipartFormData: async () => [],
      getQuery: (ev: Ev) => ev.query ?? {},
      getHeader: () => undefined,
      getRequestIP: () => "198.51.100.7",
      setResponseHeader: () => undefined,
      setResponseHeaders: () => undefined,
      useRuntimeConfig: () => ({ public: {} }),
      describeAgent: () => "Firefox",
    };
    for (const [name, value] of Object.entries(nitro)) vi.stubGlobal(name, value);
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ name: string }[]>`SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => t.name).join(", ")} CASCADE`);
    await prisma.orgSettings.create({ data: { id: "org", reportLinks: true, customerLetter: true, pdfPasswords: "choose" } });
    w = await people(prisma);
    e = await fullEngagement(prisma, w);
    await prisma.role.createMany({ data: Object.entries(ROLES).map(([key, permissions]) => ({ id: key, key, name: key, permissions })) });
    await prisma.user.createMany({ data: Object.entries(PEOPLE).map(([who, p]) => ({ id: id(who as Who), email: `${who}@fjord.example`, name: who, roleId: p.role, customerId: "customer" in p ? w.customer.id : null })) });
    await prisma.engagementMember.createMany({ data: Object.entries(PEOPLE).flatMap(([who, p]) => ("team" in p ? [{ engagementId: e.id, userId: id(who as Who), role: p.team }] : [])) });
    await prisma.systemOwner.create({ data: { systemId: w.system.id, userId: id("owner"), role: "owner" } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await rm(uploads, { recursive: true, force: true });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("who may", () => {
    it("lock: its lead and whoever manages everything, with a role that allows it", async () => {
      const answers = Object.fromEntries(await Promise.all((Object.keys(PEOPLE) as Who[]).map(async (who) => [who, (await ask("engagements/[id]/lock/index.get", { who })).status])));
      expect(answers).toEqual({ lead: 200, security: 200, plain: 403, tester: 403, viewer: 403, admin: 404, owner: 404, contact: 404, stranger: 404 });
      for (const who of ["plain", "tester", "viewer", "admin", "owner", "contact", "stranger"] as const) {
        for (const file of ["index.post", "confirm.post", "unlock.post", "again.post"]) expect([403, 404], `${who} ${file}`).toContain((await ask(`engagements/[id]/lock/${file}`, { who, body: { passphrase: "x", reading: false } })).status);
      }
      expect((await ask("engagements/[id]/lock/index.post")).status).toBe(401);
      expect(await prisma.engagementLock.count()).toBe(0);
    });

    it("lock it only when its report is delivered, and once", async () => {
      await prisma.engagement.update({ where: { id: e.id }, data: { status: "reporting" } });
      expect(await ask("engagements/[id]/lock/index.post", { who: "lead" })).toMatchObject({ status: 409, said: expect.stringContaining("delivered") });
      await prisma.engagement.update({ where: { id: e.id }, data: { status: "closed" } });
      await locked();
      expect(await ask("engagements/[id]/lock/index.post", { who: "lead" })).toMatchObject({ status: 403, said: expect.stringContaining("locked away") });
    });
  });

  describe("before it is locked", () => {
    it("somebody hears what is still open, and has to say that they know", async () => {
      await prisma.finding.update({ where: { id: e.second.id }, data: { status: "open" } });
      expect((await ask("engagements/[id]/lock/index.get", { who: "lead" })).got).toMatchObject({ open: 1, unreleased: 1, links: 0, backups: null });
      const no = await ask("engagements/[id]/lock/index.post", { who: "lead" });
      expect(no).toMatchObject({ status: 409, data: { code: "open_findings", open: 1 } });
      expect(await prisma.engagementLock.count()).toBe(0);
      expect((await ask("engagements/[id]/lock/index.post", { who: "lead", body: { evenOpen: 1 } })).status).toBe(200);
      // One more was opened since they read that.
      await prisma.finding.update({ where: { id: e.first.id }, data: { status: "in_progress" } });
      expect((await ask("engagements/[id]/lock/index.post", { who: "lead", body: { evenOpen: 1 } })).status).toBe(409);
    });

    it("the whole passphrase is typed back by the one who got it, and it is written nowhere", async () => {
      const { got } = await ask<{ passphrase: string }>("engagements/[id]/lock/index.post", { who: "lead", body: { reason: "Old" } });
      const confirm = (who: Who, passphrase: string) => ask("engagements/[id]/lock/confirm.post", { who, body: { passphrase } });
      expect(await confirm("lead", got.passphrase.slice(0, 11))).toMatchObject({ status: 400, said: expect.stringContaining("missing") });
      const { got: other } = await ask<{ passphrase: string }>("engagements/[id]/lock/index.post", { who: "security" });
      expect(await confirm("lead", got.passphrase)).toMatchObject({ status: 409, said: expect.stringContaining("Start again") });
      expect((await confirm("security", got.passphrase)).status).toBe(400);
      expect(await stateOf()).toBe("");
      expect((await confirm("security", other.passphrase.toUpperCase().replaceAll("-", " "))).status).toBe(200);
      expect(await stateOf()).toBe("locking");
      const kept = JSON.stringify([await prisma.engagementLock.findMany(), await prisma.job.findMany(), await prisma.activityEvent.findMany()], (_, v) => (typeof v === "bigint" ? String(v) : v));
      for (const p of [got.passphrase, other.passphrase, got.passphrase.replaceAll("-", "")]) expect(kept).not.toContain(p);
      expect((await events("asked_to_lock")).map((x) => x.actorId)).toEqual([id("security")]);
    });
  });

  describe("guessing the passphrase", () => {
    it("is written down, and ends after ten attempts", async () => {
      const right = await locked();
      const { newPassphrase } = await import("../../../packages/db/src/lock/crypt");
      // What isn't a passphrase at all is told so, and is no attempt.
      for (let i = 0; i < 12; i++) expect((await ask("engagements/[id]/lock/unlock.post", { who: "lead", body: { passphrase: "hunter2", reading: false } })).status).toBe(400);
      expect(await events("wrong_passphrase")).toHaveLength(0);
      // One was used up when it was typed back.
      for (let i = 0; i < 9; i++) expect(await ask("engagements/[id]/lock/unlock.post", { who: "lead", body: { passphrase: newPassphrase(), reading: false } })).toMatchObject({ status: 400, said: expect.stringContaining("isn't the passphrase") });
      expect((await ask("engagements/[id]/lock/unlock.post", { who: "lead", body: { passphrase: right, reading: false } })).status).toBe(429);
      const wrong = await events("wrong_passphrase");
      expect(wrong).toHaveLength(9);
      expect(wrong[0]!.metadata).toMatchObject({ code: e.code });
      expect(await stateOf()).toBe("locked");
    }, 60_000);
  });

  describe("while it is locked away", () => {
    /** Routes about one engagement or something in it, by the parameter that says which. */
    const routes = async (method: RegExp) =>
      (await readdir(API, { recursive: true }))
        .map((f) => f.replaceAll("\\", "/"))
        .filter((f) => /^(engagements|findings|evidence|retests|threads|comments|notes|sections|checklists|checklist-items|attack-paths|print)\/\[id\]/.test(f) && method.test(f))
        .map((f) => f.replace(/\.ts$/, ""));
    /** Of something in this engagement, for the routes that begin with it. */
    const idsOf = async () => ({
      engagements: e.id,
      print: e.id,
      findings: e.first.id,
      evidence: (await prisma.evidence.findFirstOrThrow({ where: { findingId: e.first.id } })).id,
      retests: (await prisma.retest.findFirstOrThrow({ where: { findingId: e.first.id } })).id,
      threads: (await prisma.commentThread.findFirstOrThrow({ where: { findingId: null } })).id,
      comments: (await prisma.comment.findFirstOrThrow({ where: { thread: { findingId: e.first.id } } })).id,
      notes: (await prisma.engagementNote.findFirstOrThrow({ where: { engagementId: e.id } })).id,
      sections: (await prisma.reportSection.findFirstOrThrow({ where: { engagementId: e.id } })).id,
      checklists: (await prisma.engagementChecklist.findFirstOrThrow({ where: { engagementId: e.id } })).id,
      "checklist-items": (await prisma.checklistItem.findFirstOrThrow()).id,
      "attack-paths": (await prisma.attackPath.findFirstOrThrow({ where: { engagementId: e.id } })).id,
    });
    const MORE = { n: "1", link: "x", token: "x" };
    /** Enough for most of them to get past what they check of it. */
    const BODY = { status: "closed", to: "draft", format: "pdf", version: 1, body: "x", field: "x", reason: "x", until: null, plugin: "tracker", exporter: "x", name: "x", title: "x", findings: [], systemIds: [], members: [], items: [], ids: [], result: "passed", kind: "text" };

    it("no route but its own page, and the ones for unlocking and keeping it, gives anything", async () => {
      const ids = await idsOf();
      await locked();
      const works: string[] = [];
      for (const file of await routes(/\.ts$/)) {
        const kind = file.split("/")[0] as keyof typeof ids;
        const a = await ask(file, { who: "security", params: { id: ids[kind], ...MORE }, body: { ...BODY, passphrase: "x", reading: true } });
        if (a.status === 200) works.push(file);
        // Whoever had it open or follows an old link hears where it went.
        else if (kind === "findings" || (kind === "engagements" && !/lock\/|keep|status|index\.delete/.test(file))) expect([423, 403], `${file}: ${a.said}`).toContain(a.status);
        else expect([400, 403, 404, 409, 423], `${file}: ${a.said}`).toContain(a.status);
      }
      expect(works.sort()).toEqual(["engagements/[id]/index.get", "engagements/[id]/keep.post", "engagements/[id]/lock/index.get"]);
    }, 120_000);

    it("nothing changes in one that is open for reading, or on its way out", async () => {
      const passphrase = await locked();
      await unlocked(passphrase, true);
      const ids = await idsOf();
      for (const state of ["reading", "locking"]) {
        await prisma.engagement.update({ where: { id: e.id }, data: { lock: state } });
        const works: string[] = [];
        for (const file of await routes(/\.(post|put|patch|delete)\.ts$/)) {
          if (file.includes("/lock/")) continue;
          const kind = file.split("/")[0] as keyof typeof ids;
          // Its lead, who may do most, and whoever manages all of them.
          for (const who of ["lead", "security"] as const) {
            const a = await ask(file, { who, params: { id: ids[kind], ...MORE }, body: { ...BODY, field: ids.sections } });
            if (a.status === 200) works.push(`${who} ${file}`);
            else expect([403, 404, 409], `${state} ${who} ${file}: ${a.said}`).toContain(a.status);
          }
        }
        // Reading what is there, and when it is deleted, which isn't in it.
        const fine = ["keep.post", "pdf-password/show.post", "report/file.post"].map((f) => `engagements/[id]/${f}`);
        expect(works.sort(), state).toEqual(["lead", "security"].flatMap((who) => fine.map((f) => `${who} ${f}`)).sort());
      }
      const finding = await prisma.finding.findUniqueOrThrow({ where: { id: e.first.id } });
      expect(finding).toMatchObject({ title: e.first.title, status: "resolved" });
    }, 120_000);

    it("its page says so: all of it to the team, and to those who got the report that it is", async () => {
      await prisma.finding.update({ where: { id: e.second.id }, data: { status: "open" } });
      await locked("Two years since it was closed");
      type Page = { title: string; summary: string; lock: Record<string, unknown>; findings: { total: number; open: number; severity: Record<string, number> }; reports: unknown[]; team: unknown[]; access: Record<string, unknown> };
      const team = (await ask<Page>("engagements/[id]/index.get", { who: "tester" })).got;
      expect(team).toMatchObject({ title: "Portal test", summary: "", reports: [], lock: { state: "locked", away: true, canLock: false, canUnlock: false, reason: "Two years since it was closed", by: { name: "lead" }, contents: { findings: 3, reports: 1 } } });
      expect(team.findings).toMatchObject({ total: 2, open: 0, severity: { high: 1, low: 1 } });
      expect(team.team.length).toBeGreaterThan(3);
      expect((await ask<Page>("engagements/[id]/index.get", { who: "lead" })).got.lock).toMatchObject({ canUnlock: true });
      for (const who of ["owner", "contact"] as const) {
        const page = (await ask<Page>("engagements/[id]/index.get", { who })).got;
        expect(page.lock, who).toMatchObject({ state: "locked", canUnlock: false, reason: "", by: null, contents: null });
        expect(page.findings.total, who).toBe(2);
        // Their old link to a finding says it too, and one that was never released to them doesn't exist.
        expect(await ask("findings/[id]/index.get", { who, params: { id: e.first.id } }), who).toMatchObject({ status: 423, data: { engagement: { id: e.id, code: e.code } } });
        expect((await ask("findings/[id]/index.get", { who, params: { id: e.third.id } })).status, who).toBe(404);
      }
      expect((await ask("engagements/[id]/index.get", { who: "stranger" })).status).toBe(404);
      expect((await ask("findings/[id]/index.get", { who: "stranger", params: { id: e.first.id } })).status).toBe(404);
    });

    it("lists, search and numbers go on without it", async () => {
      const insights = async () => (await ask<{ foundTotal: number; resolvedTotal: number; open: { total: number }; topSystems: unknown[]; mttr: { overall: unknown } }>("insights/index.get", { who: "security", query: { range: "all" } })).got;
      await prisma.finding.update({ where: { id: e.second.id }, data: { status: "open" } });
      const before = await insights();
      expect(before).toMatchObject({ foundTotal: 2, resolvedTotal: 1, open: { total: 1 } });
      const list = async (who: Who) => (await ask<{ items: { id: string; locked: boolean; findings: { total: number } }[] }>("engagements/index.get", { who })).got.items.find((x) => x.id === e.id);
      expect(await list("viewer")).toMatchObject({ locked: false, findings: { total: 2 } });
      await locked();
      expect(await list("viewer")).toMatchObject({ locked: true, findings: { total: 2 } });
      const after = await insights();
      expect(after).toMatchObject({ foundTotal: 2, resolvedTotal: 1, mttr: before.mttr, open: { total: 0 }, topSystems: [] });
      // By the number of a finding in it, as it is in the report.
      const found = (await ask<{ findings: unknown[]; engagements: { id: string; locked: boolean }[] }>("search.get", { who: "viewer", query: { q: `${e.code}-F-01` } })).got;
      expect(found).toMatchObject({ findings: [], engagements: [{ id: e.id, locked: true }] });
      expect((await ask<{ findings: unknown[] }>("search.get", { who: "viewer", query: { q: e.secret } })).got.findings).toEqual([]);
      const system = (await ask<{ engagements: { locked: boolean; deliveredAt: string }[]; risk: { open: Record<string, number> }; findings: unknown[] }>("systems/[id]/index.get", { who: "viewer", params: { id: w.system.id } })).got;
      expect(system).toMatchObject({ engagements: [{ locked: true, deliveredAt: e.deliveredAt!.toISOString() }], findings: [] });
      expect(Object.values(system.risk.open).every((n) => n === 0)).toBe(true);
    });

    it("its system stays, and neither it nor its customer can be changed under it", async () => {
      await neighbour(prisma, w, e);
      await locked();
      await prisma.role.update({ where: { id: "manages" }, data: { permissions: { push: "systems.manage" } } });
      await prisma.engagementSystem.deleteMany({ where: { systemId: w.system.id } });
      // Archived, as every system with a finding.
      expect((await ask("systems/[id]/index.delete", { who: "security", params: { id: w.system.id } })).got).toEqual({ archived: true });
      const other = await prisma.customer.create({ data: { key: "KELP", name: "Kelpie Pay" } });
      expect(await ask("customers/move.post", { who: "security", body: { to: other.id, engagementIds: [e.id] } })).toMatchObject({ status: 409, said: expect.stringContaining("Unlock it first") });
    });

    it("agents and plugins hear it in words", async () => {
      await prisma.role.create({ data: { id: "agent", key: "agent", name: "Agent", permissions: ["agent.submit", "findings.write"] } });
      const bot = await prisma.user.create({ data: { email: "bot@fjord.example", name: "Bot", kind: "agent", roleId: "agent", memberships: { create: { engagementId: e.id, role: "agent" } } } });
      await locked();
      const agent = { ...(utils as typeof import("../server/utils/auth")).accountOf(await prisma.user.findUniqueOrThrow({ where: { id: bot.id }, select: (utils as typeof import("../server/utils/auth")).ACCOUNT })), tokenScope: "write" as const };
      const { listEngagementsFor, engagementBrief, addEvidence } = utils as typeof import("../server/utils/agent");
      expect(await listEngagementsFor(agent as never, true)).toMatchObject([{ id: e.id, lockedAway: true, acceptsSubmissions: false }]);
      await expect(engagementBrief(agent as never, e.id)).rejects.toMatchObject({ statusCode: 423, message: expect.stringContaining("locked away") });
      await expect(addEvidence(agent as never, e.first.id, { evidence: [], affected: [] } as never)).rejects.toMatchObject({ statusCode: 423 });

      const { agentLogActivity } = utils as typeof import("../server/utils/activity-log");
      await expect(agentLogActivity(agent as never, e.id, { entries: [] })).rejects.toMatchObject({ statusCode: 423 });

      const { answerCall } = await import("../server/utils/plugins/calls");
      const plugin = { id: w.plugin.id, accountId: w.agent.id, secrets: {}, package: { manifest: { name: "Tracker", permissions: ["read:findings", "read:engagements", "read:drafts", "write:comments", "write:findings", "write:notes", "read:reports"], settings: [], schedules: [], report: [], importers: [] } } };
      const call = async (method: string, ...args: unknown[]) => JSON.parse(await answerCall({ plugin, person: null, event: null, fetches: 0 } as never, method, JSON.stringify(args))) as { error?: { message: string; code: string } };
      for (const [method, about] of [["engagements.get", e.id], ["findings.get", e.first.id]] as const) expect(await call(method, about), method).toEqual({ error: { code: "conflict", message: "This engagement is locked away." } });
    });

    it("the parts of the file can't be downloaded by anybody", async () => {
      await locked();
      const part = await prisma.asset.findFirstOrThrow({ where: { kind: "locked" } });
      for (const who of ["lead", "security", "admin", "owner"] as const) expect((await ask("assets/[id].get", { who, params: { id: part.id } })).status, who).toBe(404);
    });
  });

  describe("opening it again", () => {
    it("for reading, once more, for good: all of it is written down with who did it", async () => {
      const passphrase = await locked();
      await unlocked(passphrase, true);
      expect(await stateOf()).toBe("reading");
      expect((await ask<{ title: string }>("findings/[id]/index.get", { who: "owner", params: { id: e.first.id } })).got.title).toBe(e.first.title);
      expect((await ask("engagements/[id]/lock/again.post", { who: "lead" })).status).toBe(200);
      expect((await ask("engagements/[id]/lock/again.post", { who: "lead" })).status).toBe(409);
      await lock.lockAway(e.id);
      expect(await stateOf()).toBe("locked");
      await unlocked(passphrase, false);
      expect(await stateOf()).toBe("");
      expect((await events("asked_to_unlock")).map((x) => (x.metadata as { reading: boolean }).reading)).toEqual([true, false]);
      expect((await events("asked_to_lock")).map((x) => (x.metadata as { again?: boolean }).again ?? false)).toEqual([false, true]);
      expect((await ask("notes/[id].delete", { who: "security", params: { id: (await prisma.engagementNote.findFirstOrThrow({ where: { engagementId: e.id } })).id } })).status).toBe(200);
    }, 60_000);
  });

  describe("deleting after a time", () => {
    const patch = (body: object, who: Who = "admin") => ask<{ cleanUpMonths: number; cleanUpWhat: string[] }>("settings/index.patch", { who, body });

    it("is off, is for administrators, and needs both a time and what to delete", async () => {
      expect(await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } })).toMatchObject({ cleanUpMonths: 0, cleanUpWhat: [] });
      expect((await patch({ cleanUpMonths: 12, cleanUpWhat: ["evidence"] }, "security")).status).toBe(403);
      expect((await patch({ cleanUpMonths: 12 })).status).toBe(400);
      for (const bad of [{ cleanUpMonths: -1 }, { cleanUpMonths: 121 }, { cleanUpMonths: null }, { cleanUpWhat: ["everything"] }]) expect((await patch(bad)).status, JSON.stringify(bad)).toBe(400);
      expect((await patch({ cleanUpMonths: 12, cleanUpWhat: ["evidence"] })).got).toMatchObject({ cleanUpMonths: 12, cleanUpWhat: ["evidence"] });
      const [event] = await prisma.activityEvent.findMany({ where: { action: "updated_settings" } });
      expect(event!.metadata).toMatchObject({ cleanUpBefore: { months: 0, what: [] }, cleanUpAfter: { months: 12, what: ["evidence"] } });
    });

    it("lists what is coming to administrators, and one that is turned off forgets what it announced", async () => {
      await prisma.engagement.update({ where: { id: e.id }, data: { deliveredAt: new Date(Date.now() - 500 * 86_400_000) } });
      await patch({ cleanUpMonths: 12, cleanUpWhat: ["evidence", "comments"] });
      for (const who of ["lead", "security", "owner"] as const) expect((await ask("settings/old-engagements/index.get", { who })).status, who).toBe(403);
      const list = async () => (await ask<{ total: number; comingUp: { what: string[]; announced: boolean; dueAt: string; engagement: { id: string } }[] }>("settings/old-engagements/index.get", { who: "admin" })).got;
      expect(await list()).toMatchObject({ total: 1, comingUp: [{ what: ["evidence", "comments"], announced: false, engagement: { id: e.id } }] });
      await lock.lookAfterCleanUps(new Date());
      const { comingUp: [next] } = await list();
      expect(next!.announced).toBe(true);
      expect(new Date(next!.dueAt).getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
      await patch({ cleanUpMonths: 0 });
      expect((await list()).total).toBe(0);
      expect(await prisma.engagementCleanUp.findUnique({ where: { engagementId: e.id } })).toMatchObject({ dueAt: null, announcedAt: null, what: [] });
    });

    it("counts for one customer in its own way, or not at all", async () => {
      await prisma.engagement.update({ where: { id: e.id }, data: { deliveredAt: new Date(Date.now() - 500 * 86_400_000) } });
      await patch({ cleanUpMonths: 12, cleanUpWhat: ["evidence"] });
      const own = (body: object, who: Who = "security") => ask("customers/[id]/index.patch", { who, params: { id: w.customer.id }, body });
      expect((await own({ cleanUpMonths: 0 }, "lead")).status).toBe(403);
      expect((await own({ cleanUpMonths: 24 })).status).toBe(400);
      expect((await own({ cleanUpMonths: 0 })).status).toBe(200);
      const list = async () => (await ask<{ total: number; customers: unknown[] }>("settings/old-engagements/index.get", { who: "admin" })).got;
      expect(await list()).toMatchObject({ total: 0, customers: [{ name: "Nordlys Energi", cleanUpMonths: 0 }] });
      expect((await own({ cleanUpMonths: null })).status).toBe(200);
      expect(await list()).toMatchObject({ total: 1, customers: [] });
    });

    it("waits for one that is kept longer, with a reason and an end", async () => {
      await prisma.engagement.update({ where: { id: e.id }, data: { deliveredAt: new Date(Date.now() - 500 * 86_400_000) } });
      await patch({ cleanUpMonths: 12, cleanUpWhat: ["evidence"] });
      const keep = (who: Who, days: number | null, reason = "There is a dispute about it") => ask("engagements/[id]/keep.post", { who, body: { until: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(), reason } });
      for (const who of ["tester", "viewer"] as const) expect((await keep(who, 90)).status, who).toBe(403);
      for (const who of ["owner", "contact"] as const) expect((await keep(who, 90)).status, who).toBe(403);
      expect((await keep("stranger", 90)).status).toBe(404);
      expect((await keep("lead", -1)).status).toBe(400);
      expect((await keep("lead", 1200)).status).toBe(400);
      expect((await keep("lead", 90, "")).status).toBe(400);
      for (const who of ["lead", "security", "admin"] as const) expect((await keep(who, 90)).status, who).toBe(200);
      const [event] = await events("kept_longer");
      expect(event!.metadata).toMatchObject({ code: e.code, reason: "There is a dispute about it" });
      const { cleanUp } = (await ask<{ cleanUp: { next: { dueAt: string }; keepReason: string; canKeep: boolean } }>("engagements/[id]/index.get", { who: "lead" })).got;
      expect(cleanUp).toMatchObject({ keepReason: "There is a dispute about it", canKeep: true });
      expect(new Date(cleanUp.next.dueAt).getTime() - Date.now()).toBeGreaterThan(89 * 86_400_000);
      expect((await keep("lead", null)).status).toBe(200);
      expect(await prisma.engagement.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ keepUntil: null, keepReason: "" });
    });
  });
});
