import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Permission } from "@flawtrail/core";
import type { Email, Finding, Job, OrgSettings, Prisma, PrismaClient } from "@flawtrail/db";
import { mailServer, textOf } from "./mail-server";

// Who hears about what, and what an email may say, against a real
// PostgreSQL, in a database for tests (database.ts), and a mail server on this
// machine. Everything has its own people and systems; the settings are never
// changed, only answered differently in here.
process.env.NUXT_PUBLIC_ORIGIN = "https://reports.nordlys.example";
const hasDb = !!process.env.TEST_DATABASE_URL;

const RUN = randomUUID().slice(0, 8);
const DAY = 86_400_000;
let real: PrismaClient;
let prisma: PrismaClient;
let db: typeof import("@flawtrail/db");
let worker: typeof import("../src/email");
let queue: typeof import("../src/queue");
let server: Awaited<ReturnType<typeof mailServer>>;
let org: Partial<OrgSettings>;

const ROLES = {
  owner: ["remediation.manage", "comments.write"],
  tester: ["findings.write", "retests.perform", "comments.write"],
  lead: ["findings.write", "findings.review", "retests.perform", "comments.write"],
  manager: ["engagements.view_all", "engagements.manage", "findings.review", "retests.perform", "inbox.triage", "remediation.manage", "comments.write"],
  viewer: ["systems.view_all"],
} satisfies Record<string, Permission[]>;
const PEOPLE = {
  owner: "owner", technical: "owner", otherOwner: "owner", fixer: "owner", quiet: "owner", gone: "owner",
  tester: "tester", stranger: "tester", lead: "lead", manager: "manager", viewer: "viewer", agent: "owner",
} satisfies Record<string, keyof typeof ROLES>;
type Who = keyof typeof PEOPLE;
const id = (who: Who) => `mail-${RUN}-${who}`;
const address = (who: Who) => `${id(who)}@nordlys.invalid`;
const ids = { system: `mail-${RUN}-system`, other: `mail-${RUN}-other`, engagement: `mail-${RUN}-engagement` };
const CODE = `ZZ-${RUN}`;

beforeAll(async () => {
  if (!hasDb) return;
  db = await import("@flawtrail/db");
  worker = await import("../src/email");
  queue = await import("../src/queue");
  real = db.getPrisma();
  prisma = real.$extends({ query: { orgSettings: { findUnique: async ({ args, query }) => ({ ...(await query(args)), ...org }) as never } } }) as unknown as PrismaClient;

  await real.role.createMany({ data: Object.entries(ROLES).map(([key, permissions]) => ({ id: `mail-${RUN}-role-${key}`, key: `mail-${RUN}-${key}`, name: key, permissions })) });
  await real.user.createMany({
    data: (Object.keys(PEOPLE) as Who[]).map((who) => ({
      id: id(who), email: address(who), name: who, roleId: `mail-${RUN}-role-${PEOPLE[who]}`,
      kind: who === "agent" ? "agent" : "human", isActive: who !== "gone", emailOff: who === "quiet" ? ["released", "deadline"] : [],
    })),
  });
  await real.system.createMany({ data: [{ id: ids.system, key: `Z${RUN}`, name: "Payments" }, { id: ids.other, key: `Y${RUN}`, name: "Grid" }] });
  await real.systemOwner.createMany({
    data: [...(["owner", "technical", "quiet", "gone", "agent"] as const).map((who) => ({ systemId: ids.system, userId: id(who), role: who === "technical" ? "technical" : "owner" })), { systemId: ids.other, userId: id("otherOwner") }],
  });
  await real.engagement.create({
    data: {
      id: ids.engagement, code: CODE, title: "Payments secret plan", type: "web_app", status: "delivered",
      systems: { create: [{ systemId: ids.system }, { systemId: ids.other }] },
      members: { create: [{ userId: id("tester"), role: "tester" }, { userId: id("lead"), role: "lead" }] },
    },
  });
});
beforeEach(async () => {
  if (!hasDb) return;
  server = await mailServer();
  org = { emailEnabled: true, smtpHost: "127.0.0.1", smtpPort: server.port, smtpSecurity: "none", smtpUser: "", smtpPassword: "", emailFrom: "pentest@nordlys.invalid", emailDetails: false, appTitle: "Reports", orgName: "Nordlys Energi", accentColor: "" };
});
const mine: Prisma.EmailWhereInput = { OR: [{ engagementId: ids.engagement }, { userId: { startsWith: `mail-${RUN}` } }] };
afterEach(async () => {
  if (!hasDb) return;
  await server.close();
  await real.email.deleteMany({ where: mine });
  await real.job.deleteMany({ where: { id: { startsWith: `email:mail-${RUN}` } } });
  await real.finding.deleteMany({ where: { engagementId: ids.engagement } });
  await real.commentThread.deleteMany({ where: { engagementId: ids.engagement } });
  await real.inboxItem.deleteMany({ where: { title: { startsWith: RUN } } });
  await real.engagement.update({ where: { id: ids.engagement }, data: { status: "delivered" } });
});
afterAll(async () => {
  if (!hasDb) return;
  await real.engagement.deleteMany({ where: { id: ids.engagement } });
  await real.system.deleteMany({ where: { id: { in: [ids.system, ids.other] } } });
  await real.user.deleteMany({ where: { id: { startsWith: `mail-${RUN}` } } });
  await real.role.deleteMany({ where: { id: { startsWith: `mail-${RUN}` } } });
  await real.$disconnect();
});

let number = 0;
const finding = (data: Partial<Prisma.FindingUncheckedCreateInput> = {}) =>
  real.finding.create({ data: { engagementId: ids.engagement, systemId: ids.system, number: ++number, title: "SQL injection at 10.1.2.3", severity: "high", state: "ready", releasedAt: new Date(Date.now() - 2 * DAY), status: "open", createdById: id("tester"), ...data } });
const happened = (action: string, f: Finding | null, by: Who | null, metadata: object = {}, entityId?: string) =>
  db.queueEmails(prisma, { action, actorId: by && id(by), findingId: f?.id ?? null, entityId: entityId ?? f?.id ?? null, metadata });
const waiting = () => real.email.findMany({ where: { ...mine, status: "queued" } });
/** Who has something waiting, of the people in here. */
const who = async () => (await waiting()).filter((e) => e.userId.startsWith(`mail-${RUN}`)).map((e) => e.userId.slice(`mail-${RUN}-`.length)).sort();
/** Deadlines of the whole database are looked at; only what is about this engagement stays. */
async function sweep(): Promise<Email[]> {
  await db.queueDeadlines(prisma);
  await real.email.deleteMany({ where: { kind: "deadline", status: "queued", NOT: { engagementId: ids.engagement } } });
  return (await waiting()).filter((e) => e.kind === "deadline");
}
const later = (minutes = 3) => new Date(Date.now() + minutes * 60_000);

/** What a worker does for one person: gather, claim and send. */
async function work(to: Who): Promise<{ job: Job; result?: object; error?: string }> {
  await db.queueEmailJobs(prisma, later());
  const job = await real.job.update({ where: { id: `email:${id(to)}` }, data: { status: "running", attempts: { increment: 1 } } });
  try {
    const result = await worker.sendEmails(prisma, job);
    await queue.completeJob(real, job, result);
    return { job, result };
  } catch (e) {
    await queue.failJob(real, job, (e as Error).message, worker.emailPause);
    return { job, error: (e as Error).message };
  }
}
const states = async (to: Who) => (await real.email.findMany({ where: { userId: id(to) }, orderBy: { createdAt: "asc" } })).map((e) => e.status);

describe.skipIf(!hasDb)("who hears about it", () => {
  it("a release: the system's owners, not the one who did it, who left, who said no, or an agent", async () => {
    await happened("released_finding", await finding(), "technical");
    expect(await who()).toEqual(["owner"]);
    await happened("released_finding", await finding({ systemId: ids.other }), "lead");
    expect(await who()).toEqual(["otherOwner", "owner"]);
  });

  it("nothing at all while email is off, or for other events", async () => {
    await happened("created_finding", await finding(), "lead");
    org.emailEnabled = false;
    await happened("released_finding", await finding(), "lead");
    expect(await waiting()).toEqual([]);
  });

  it("a fix: who was asked just now, and who gets the result", async () => {
    const f = await finding({ fixers: { create: [{ userId: id("fixer") }, { userId: id("otherOwner") }] } });
    await happened("assigned_finding", f, "owner", { people: [id("fixer")], groups: [] });
    expect(await who()).toEqual(["fixer"]);
    await happened("retest_failed", f, "tester");
    expect(await who()).toEqual(["fixer", "fixer", "otherOwner", "owner", "quiet", "technical"]);
  });

  it("a group: everybody in it who still has an account", async () => {
    const group = await real.group.create({ data: { name: `${RUN} group`, members: { create: [{ userId: id("fixer") }, { userId: id("gone") }] } } });
    const f = await finding({ fixerGroups: { create: { groupId: group.id } } });
    await happened("assigned_finding", f, "owner", { people: [], groups: [group.id] });
    expect(await who()).toEqual(["fixer"]);
    // On a system, it hears what any owner hears.
    await real.email.deleteMany({ where: mine });
    await real.systemOwnerGroup.create({ data: { systemId: ids.system, groupId: group.id } });
    await happened("released_finding", await finding(), "technical");
    expect(await who()).toEqual(["fixer", "owner"]);
    await real.group.delete({ where: { id: group.id } });
  });

  it("a retest and a review: the people of the engagement, or else those who manage them all", async () => {
    await happened("requested_retest", await finding({ status: "ready_for_retest" }), "owner");
    expect(await who()).toEqual(["lead", "tester"]);
    await real.email.deleteMany({ where: mine });
    await happened("submitted_finding", await finding({ state: "in_review" }), "tester");
    expect(await who()).toEqual(["lead"]);
    await real.email.deleteMany({ where: mine });
    await happened("submitted_finding", await finding({ state: "in_review" }), "lead");
    expect(await who()).toEqual(["manager"]);
  });

  it("changes: whoever writes it now", async () => {
    await happened("requested_finding_changes", await finding({ state: "changes_requested", assigneeId: id("lead") }), "manager");
    await happened("requested_finding_changes", await finding({ state: "changes_requested" }), "manager");
    expect(await who()).toEqual(["lead", "tester"]);
  });

  it("a comment: the writer, whoever fixes it and who took part, and an internal one never the owners", async () => {
    const f = await finding();
    const thread = async (visibility: string, ...authors: Who[]) =>
      (await real.commentThread.create({ data: { engagementId: ids.engagement, findingId: f.id, visibility, createdById: id(authors[0]!), comments: { create: authors.map((a) => ({ authorId: id(a), body: "Secret words" })) } } })).id;
    const internal = await thread("internal", "lead", "manager");
    await happened("commented", f, "manager", { thread: internal, visibility: "internal" });
    expect(await who()).toEqual(["lead", "tester"]);
    await real.email.deleteMany({ where: mine });
    const shared = await thread("shared", "owner");
    await happened("commented", f, "owner", { thread: shared, visibility: "shared" });
    expect(await who()).toEqual(["lead", "manager", "quiet", "technical", "tester"]);
    // Their own words are shared now, but what the team answered to them isn't.
    await real.email.deleteMany({ where: mine });
    await real.comment.updateMany({ where: { threadId: internal, authorId: id("manager") }, data: { threadId: shared, sharedAt: new Date() } });
    await happened("commented", f, "lead", { thread: internal, visibility: "internal" });
    expect(await who()).toEqual(["manager", "tester"]);
    // Text and names of what was said stay where they are.
    expect(JSON.stringify(await waiting())).not.toContain("Secret");
  });

  it("the shared inbox: who sorts it, once per report", async () => {
    const item = await real.inboxItem.create({ data: { title: `${RUN} report` } });
    await happened("reported_finding", null, "tester", {}, item.id);
    await happened("reported_finding", null, "agent", { merged: true }, item.id);
    const rows = await real.email.findMany({ where: { kind: "inbox", data: { equals: { item: item.id } } } });
    await real.email.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    expect(rows.filter((r) => r.userId.startsWith(`mail-${RUN}`)).map((r) => r.userId)).toEqual([id("manager")]);
  });

  it("never stops what happened, even without a database", async () => {
    const broken = { orgSettings: { findUnique: () => Promise.reject(new Error("gone")) } } as unknown as PrismaClient;
    await expect(db.queueEmails(broken, { action: "released_finding", actorId: null, findingId: "x", entityId: "x", metadata: {} })).resolves.toBeUndefined();
  });
});

describe.skipIf(!hasDb)("deadlines", () => {
  it("are told once a week before and once when they passed, and again for a new date", async () => {
    const f = await finding({ dueAt: new Date(Date.now() + 5 * DAY) });
    await finding({ dueAt: new Date(Date.now() + 9 * DAY) });
    await finding({ dueAt: new Date(Date.now() - DAY), status: "resolved" });
    await finding({ dueAt: new Date(Date.now() + 5 * DAY), releasedAt: new Date() });
    expect((await sweep()).map((e) => e.userId).sort()).toEqual([id("owner"), id("technical")]);
    expect(await sweep()).toHaveLength(2);
    await real.finding.update({ where: { id: f.id }, data: { dueAt: new Date(Date.now() - DAY) } });
    expect(await sweep()).toHaveLength(4);
    expect(await sweep()).toHaveLength(4);
  });

  it("go to whoever fixes it, unless they can't any more", async () => {
    const f = await finding({ dueAt: new Date(Date.now() + DAY), fixers: { create: { userId: id("fixer") } } });
    expect((await sweep()).map((e) => e.userId)).toEqual([id("fixer")]);
    await real.email.deleteMany({ where: mine });
    await real.finding.update({ where: { id: f.id }, data: { fixers: { deleteMany: {}, create: { userId: id("gone") } } } });
    expect((await sweep()).map((e) => e.userId).sort()).toEqual([id("owner"), id("technical")]);
  });

  it("stay told while the finding is open, long after other rows are gone", async () => {
    const f = await finding({ dueAt: new Date(Date.now() - 40 * DAY), releasedAt: new Date(Date.now() - 60 * DAY) });
    await sweep();
    await real.email.updateMany({ where: mine, data: { status: "sent", createdAt: new Date(Date.now() - 39 * DAY) } });
    await real.email.create({ data: { userId: id("owner"), kind: "released", findingId: f.id, engagementId: ids.engagement, status: "sent", createdAt: new Date(Date.now() - 39 * DAY) } });
    await db.tidyEmails(prisma);
    expect((await real.email.findMany({ where: mine })).map((e) => e.kind)).toEqual(["deadline", "deadline"]);
    expect(await sweep()).toEqual([]);
    await real.finding.update({ where: { id: f.id }, data: { status: "resolved" } });
    await db.tidyEmails(prisma);
    expect(await real.email.count({ where: mine })).toBe(0);
  });
});

describe.skipIf(!hasDb)("sending", () => {
  it("gathers a whole report in one email that says how many and where, and no more", async () => {
    for (let i = 0; i < 20; i++) await happened("released_finding", await finding(), "lead");
    // Not before a couple of minutes have passed.
    await db.queueEmailJobs(prisma);
    expect(await real.job.count({ where: { id: `email:${id("owner")}` } })).toBe(0);

    expect(await work("owner")).toMatchObject({ result: { sent: 20 } });
    expect(server.received).toHaveLength(1);
    const [m] = server.received;
    expect(m!.to).toEqual([address("owner")]);
    expect(m!.data).toMatch(/^Subject: 20 new findings to fix\r$/m);
    const text = textOf(m!.data);
    expect(text).toContain("Payments");
    expect(text).toContain(`https://reports.nordlys.example/findings?system=${ids.system}`);
    expect(m!.data + text).not.toMatch(/SQL|10\.1\.2\.3|High|secret plan/);
    expect(new Set(await states("owner"))).toEqual(new Set(["sent"]));
    // The next one starts over.
    await happened("released_finding", await finding(), "lead");
    expect(await work("owner")).toMatchObject({ result: { sent: 1 } });
    expect(server.received).toHaveLength(2);
  });

  it("names findings when the organisation allows it, still without what they say", async () => {
    org.emailDetails = true;
    const f = await finding({ affected: ["https://pay.nordlys.invalid/refund"], plainText: "The whole story", dueAt: new Date("2027-01-03T12:00:00Z") });
    await happened("released_finding", f, "lead");
    await work("owner");
    const text = textOf(server.received[0]!.data);
    expect(text).toContain("- SQL injection at 10.\u200b1.");
    expect(text).toContain(`(${CODE}-F${String(f.number).padStart(2, "0")} · High · Fix by 3 January 2027)`);
    expect(text).not.toMatch(/refund|whole story/);
  });

  it("tells whoever shared a report by link that it was used, once, and nobody else", async () => {
    await real.role.update({ where: { id: `mail-${RUN}-role-lead` }, data: { permissions: [...ROLES.lead, "reports.deliver"] } });
    const version = await real.reportVersion.create({ data: { engagementId: ids.engagement, number: 1, content: {}, data: {}, meta: {}, components: [] } });
    const link = await real.reportLink.create({ data: { versionId: version.id, tokenHash: `mail-${RUN}`, passwordHash: "x", recipient: "Ingrid Solberg", createdById: id("lead"), expiresAt: later(60) } });
    const used = (first: boolean) => db.queueEmails(prisma, { action: "opened_report_link", actorId: null, findingId: null, entityId: ids.engagement, metadata: { link: link.id, first } });
    try {
      await used(true);
      await used(false);
      expect(await who()).toEqual(["lead"]);
      expect(await work("lead")).toMatchObject({ result: { sent: 1 } });
      const { data } = server.received[0]!;
      expect(data).toMatch(/^Subject: A report you shared by link was downloaded\r$/m);
      expect(textOf(data)).toContain(`https://reports.nordlys.example/engagements/${ids.engagement}/report`);
      expect(data + textOf(data)).not.toMatch(/Ingrid|secret plan/);
      // Off the team since: not theirs to know any more.
      await used(true);
      await real.engagementMember.deleteMany({ where: { engagementId: ids.engagement, userId: id("lead") } });
      expect(await work("lead")).toMatchObject({ result: { sent: 0 } });
    } finally {
      await real.engagementMember.createMany({ data: { engagementId: ids.engagement, userId: id("lead"), role: "lead" }, skipDuplicates: true });
      await real.reportVersion.delete({ where: { id: version.id } });
      await real.role.update({ where: { id: `mail-${RUN}-role-lead` }, data: { permissions: ROLES.lead } });
    }
  });

  it("writes in the language somebody chose, and else in that of the organisation", async () => {
    org.emailDetails = true;
    org.appLanguage = "nb";
    const f = await finding({ dueAt: new Date("2027-01-03T12:00:00Z") });
    await happened("released_finding", f, "lead");
    await work("owner");
    expect(server.received[0]!.data).toMatch(/^Subject: =\?|^Subject: 1 nytt funn/m);
    expect(textOf(server.received[0]!.data)).toContain("Høy · Rettes innen 3. januar 2027");
    await real.user.update({ where: { id: id("owner") }, data: { locale: "en" } });
    await happened("released_finding", await finding(), "lead");
    await work("owner");
    await real.user.update({ where: { id: id("owner") }, data: { locale: null } });
    expect(server.received[1]!.data).toMatch(/^Subject: 1 new finding to fix/m);
  });

  describe("tests people ask for", () => {
    const asked = (data: Partial<Prisma.TestRequestUncheckedCreateInput> = {}) =>
      real.testRequest.create({ data: { state: "waiting", askedById: id("owner"), contactId: id("technical"), systemIds: [ids.system], worries: "The new login keeps passwords", sentAt: new Date(), ...data } });
    const about = (action: string, by: Who, entityId: string) => db.queueEmails(prisma, { action, actorId: id(by), findingId: null, entityId, metadata: { name: "Payments" } });
    afterEach(() => real.testRequest.deleteMany({ where: { askedById: { startsWith: `mail-${RUN}` } } }));

    it("reach whoever plans tests, without what somebody wrote, and only while they wait", async () => {
      const r = await asked();
      await about("asked_for_test", "owner", r.id);
      expect(await who()).toEqual(["manager"]);
      expect(await work("manager")).toMatchObject({ result: { sent: 1 } });
      const { data } = server.received[0]!;
      expect(data).toMatch(/^Subject: Somebody asks for a test/m);
      expect(textOf(data)).toContain(`https://reports.nordlys.example/engagements?status=asked&ask=${r.id}`);
      expect(data + textOf(data)).not.toMatch(/login|passwords/);
      // Withdrawn before the email went out.
      await about("changed_test_request", "owner", r.id);
      await real.testRequest.update({ where: { id: r.id }, data: { state: "withdrawn" } });
      expect(await work("manager")).toMatchObject({ result: { sent: 0 } });
    });

    it("say to whoever asked what became of it, and to the technical contact once it is planned", async () => {
      const r = await asked({ messages: [{ id: "1", from: "team", userId: id("manager"), text: "Which environment?", at: new Date().toISOString() }], state: "question" });
      await about("asked_back", "manager", r.id);
      expect(await who()).toEqual(["owner"]);
      expect(await work("owner")).toMatchObject({ result: { sent: 1 } });
      expect(textOf(server.received[0]!.data)).toContain(`https://reports.nordlys.example/ask/${r.id}`);
      expect(textOf(server.received[0]!.data)).not.toContain("environment");
      await real.testRequest.update({ where: { id: r.id }, data: { state: "waiting" } });
      await about("answered_back", "owner", r.id);
      expect(await who()).toEqual(["manager"]);
      await real.email.deleteMany({ where: mine });
      await real.testRequest.update({ where: { id: r.id }, data: { state: "planned" } });
      await about("planned_test_request", "manager", r.id);
      expect(await who()).toEqual(["owner", "technical"]);
      expect(await work("technical")).toMatchObject({ result: { sent: 1 } });
    });

    it("remind the owners and the last lead once when a system should be tested again", async () => {
      const lead = (role: keyof typeof ROLES) => real.user.update({ where: { id: id("lead") }, data: { roleId: `mail-${RUN}-role-${role}` } });
      const sweepAgain = async () => {
        await db.asking.queueTestReminders(prisma);
        return (await real.email.findMany({ where: { ...mine, kind: "test_due" } })).map((e) => e.userId.slice(`mail-${RUN}-`.length)).sort();
      };
      await real.engagement.update({ where: { id: ids.engagement }, data: { deliveredAt: new Date(Date.now() - 340 * DAY) } });
      try {
        // Nobody asked for that.
        org = { ...org, retestMonths: null, retestRemindWeeks: 8 };
        expect(await sweepAgain()).toEqual([]);
        await real.system.update({ where: { id: ids.system }, data: { retestMonths: 12 } });
        await lead("manager");
        org = { ...org, askOwners: true };
        expect(await sweepAgain()).toEqual(["lead", "owner", "quiet"]);
        expect(await work("owner")).toMatchObject({ result: { sent: 1 } });
        expect(textOf(server.received[0]!.data)).toContain(`https://reports.nordlys.example/ask?again=${ids.engagement}&system=${ids.system}`);
        // Once, also long after the email is gone from the queue.
        await real.email.updateMany({ where: mine, data: { status: "sent", createdAt: new Date(Date.now() - 400 * DAY) } });
        await db.tidyEmails(prisma);
        expect(await sweepAgain()).toEqual(["lead", "owner", "quiet"]);
        expect((await waiting()).length).toBe(0);
        await real.email.deleteMany({ where: mine });
        // Somebody asked for it, so nobody has to be told, not even those who were about to be.
        expect(await sweepAgain()).toEqual(["lead", "owner", "quiet"]);
        await asked();
        expect(await work("owner")).toMatchObject({ result: { sent: 0 } });
        await real.email.deleteMany({ where: mine });
        expect(await sweepAgain()).toEqual([]);
      } finally {
        await lead("lead");
        await real.system.update({ where: { id: ids.system }, data: { retestMonths: null } });
        await real.engagement.update({ where: { id: ids.engagement }, data: { deliveredAt: null } });
      }
    });
  });

  it("tells nobody about something they can't open any more", async () => {
    const f = await finding();
    await happened("released_finding", f, "lead");
    await real.finding.update({ where: { id: f.id }, data: { systemId: ids.other } });
    expect(await work("owner")).toMatchObject({ result: { sent: 0 } });
    expect(await states("owner")).toEqual(["skipped"]);
    expect(server.received).toHaveLength(0);
  });

  it("asks the same question as the finding's page, for everybody and every kind", async () => {
    // Rows nobody should have got: whatever was queued, only what can be opened is told.
    const unreleased = await finding({ releasedAt: null, status: null, state: "in_review" });
    const other = await finding({ systemId: ids.other });
    const thread = await real.commentThread.create({ data: { engagementId: ids.engagement, findingId: other.id, visibility: "internal", createdById: id("lead") } });
    for (const to of Object.keys(PEOPLE) as Who[]) {
      const person = await real.user.findUniqueOrThrow({ where: { id: id(to) }, include: { role: { select: { permissions: true } }, worksFor: { select: { customerId: true } } } });
      const rows = await real.email.createManyAndReturn({
        data: (["released", "assigned", "deadline", "retest_result", "retest_request", "changes", "review", "comment"] as const).flatMap((kind) => [unreleased, other].map((f) => ({ userId: id(to), kind, findingId: f.id, engagementId: ids.engagement, data: { thread: thread.id } }))),
      });
      const told = await worker.whatWaits(prisma, person, rows as Email[], true);
      for (const row of told.rows) {
        const may = await db.access.findingAccessFor(real, db.access.viewerOf(person), row.findingId === other.id ? other : unreleased);
        expect(may, `${to} ${row.kind}`).not.toBeNull();
        if (row.kind === "comment") expect(may!.canSeeInternal, `${to} internal comment`).toBe(true);
      }
      if (["owner", "technical", "fixer", "stranger", "viewer", "agent", "gone", "quiet"].includes(to)) expect(told.rows, to).toEqual([]);
      if (to === "otherOwner") expect(told.rows.map((r) => r.kind)).toEqual(["released", "retest_result"]);
      if (to === "lead") expect(told.rows.map((r) => r.kind)).toEqual(["review", "comment"]);
    }
  });

  it("leaves out what somebody turned off or already dealt with, and deactivated people", async () => {
    await happened("released_finding", await finding(), "lead");
    const done = await finding();
    await happened("released_finding", done, "lead");
    await real.finding.update({ where: { id: done.id }, data: { status: "resolved" } });
    await real.user.update({ where: { id: id("technical") }, data: { isActive: false } });
    try {
      expect(await work("technical")).toMatchObject({ result: { sent: 0 } });
      expect(await work("owner")).toMatchObject({ result: { sent: 1 } });
      expect((await states("owner")).sort()).toEqual(["sent", "skipped"]);
    } finally {
      await real.user.update({ where: { id: id("technical") }, data: { isActive: true } });
    }
  });

  it("drops what waits when email is turned off, and tells about a deadline once it is on again", async () => {
    await finding({ dueAt: new Date(Date.now() - DAY) });
    await sweep();
    org.emailEnabled = false;
    expect(await work("owner")).toMatchObject({ result: { sent: 0 } });
    expect(await states("owner")).toEqual(["skipped"]);
    org.emailEnabled = true;
    await sweep();
    expect((await states("owner")).sort()).toEqual(["queued", "skipped"]);
  });
});

describe.skipIf(!hasDb)("when it goes wrong", () => {
  const answering = async (answer: (command: string) => string | null | undefined) => {
    await server.close();
    server = await mailServer({ answer });
    org.smtpPort = server.port;
  };

  it("tries again with pauses, takes along what came in, and gives up where it shows", async () => {
    await answering((c) => (c.startsWith("MAIL") ? "451 later" : undefined));
    await happened("released_finding", await finding(), "lead");
    const first = await work("owner");
    expect(first.error).toContain("(451)");
    const queued = await real.job.findUniqueOrThrow({ where: { id: first.job.id } });
    expect(queued).toMatchObject({ status: "queued", attempts: 1 });
    expect(queued.runAfter.getTime()).toBeGreaterThan(Date.now() + 50_000);
    // The next round doesn't start a second job, nor bring this one forward.
    await db.queueEmailJobs(prisma, later());
    expect(await real.job.findUniqueOrThrow({ where: { id: first.job.id } })).toMatchObject({ attempts: 1, runAfter: queued.runAfter });

    await real.job.update({ where: { id: first.job.id }, data: { attempts: queued.maxAttempts - 1, createdAt: new Date() } });
    await new Promise((r) => setTimeout(r, 5));
    await happened("released_finding", await finding(), "lead");
    await work("owner");
    const rows = await real.email.findMany({ where: { userId: id("owner") }, orderBy: { createdAt: "asc" } });
    // What came after the attempts began gets attempts of its own.
    expect(rows.map((r) => r.status)).toEqual(["failed", "queued"]);
    expect(rows[0]!.error).toContain("refuses the address emails come from (451)");
    await answering(() => undefined);
    expect(await work("owner")).toMatchObject({ result: { sent: 1 } });
  });

  it("doesn't bother a server that said no for good", async () => {
    await answering((c) => (c.startsWith("RCPT") ? "550 nobody" : undefined));
    await happened("released_finding", await finding(), "lead");
    expect(await work("owner")).toMatchObject({ result: { sent: 0, failed: 1 } });
    expect(await states("owner")).toEqual(["failed"]);
  });

  it("doesn't send again what may have arrived", async () => {
    await answering((c) => (c === "." ? null : undefined));
    await happened("released_finding", await finding(), "lead");
    await work("owner");
    const [row] = await real.email.findMany({ where: { userId: id("owner") } });
    expect(row).toMatchObject({ status: "failed", error: expect.stringContaining("may have arrived") });
  });

  it("nor what a worker was sending when it died", async () => {
    const f = await finding();
    await happened("released_finding", f, "lead");
    await real.email.updateMany({ where: { userId: id("owner") }, data: { status: "sending" } });
    await real.job.create({ data: { id: `email:${id("owner")}`, type: "email", payload: { userId: id("owner") }, status: "running", lockedAt: new Date() } });
    await db.tidyEmails(prisma);
    expect(await states("owner")).toEqual(["sending"]);
    await real.job.update({ where: { id: `email:${id("owner")}` }, data: { status: "queued" } });
    await db.tidyEmails(prisma);
    expect(await states("owner")).toEqual(["failed"]);
  });

  it("two workers at once make one job and one email", async () => {
    await happened("released_finding", await finding(), "lead");
    await Promise.all(Array.from({ length: 4 }, () => db.queueEmailJobs(prisma, later())));
    const job = await real.job.findUniqueOrThrow({ where: { id: `email:${id("owner")}` } });
    expect(await real.job.count({ where: { id: job.id } })).toBe(1);
    // Even if the job itself were taken twice.
    const running = await real.job.update({ where: { id: job.id }, data: { status: "running", attempts: 1 } });
    await Promise.allSettled([worker.sendEmails(prisma, running), worker.sendEmails(prisma, running)]);
    expect(server.received).toHaveLength(1);
    expect(await states("owner")).toEqual(["sent"]);
  });

  it("a worker that comes second leaves alone what the first is sending", async () => {
    await happened("released_finding", await finding(), "lead");
    await db.queueEmailJobs(prisma, later());
    const job = await real.job.update({ where: { id: `email:${id("owner")}` }, data: { status: "running", attempts: 1 } });
    const second = prisma.$extends({
      query: {
        email: {
          findMany: async ({ args, query }) => {
            const rows = await query(args);
            await real.email.updateMany({ where: { userId: id("owner") }, data: { status: "sending" } });
            return rows;
          },
        },
      },
    }) as unknown as PrismaClient;
    await expect(worker.sendEmails(second, job)).rejects.toThrow();
    expect(await states("owner")).toEqual(["sending"]);
    expect(server.received).toEqual([]);
  });
});
