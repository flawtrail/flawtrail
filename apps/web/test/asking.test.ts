import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma, PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// Tests that people ask for: who may ask for what, who sees it, and what
// planning makes of it. The routes run as they are, against a real PostgreSQL in
// a database of its own, and are skipped without DATABASE_URL.

await testDatabase("_asking_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

type Caught = Error & { statusCode: number };
const refused = (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o);
vi.stubGlobal("createError", refused);
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);

const RUN = randomBytes(4).toString("hex");
const pid = (what: string) => `ask-${RUN}-${what}`;
const ROLES = {
  plans: ["engagements.manage", "engagements.view_all", "systems.view_all", "remediation.manage", "findings.write", "settings.manage"],
  tests: ["engagements.view_all", "findings.write"],
  hired: ["findings.write"],
  owns: ["remediation.manage"],
  follows: ["systems.view_all", "remediation.manage"],
  reads: ["systems.view_all"],
};
const PEOPLE = {
  lead: { role: "plans" },
  second: { role: "plans" },
  /** Plans tests, for one customer only. */
  partner: { role: "plans", for: "fjellnett" },
  tester: { role: "tests" },
  hired: { role: "hired" },
  owner: { role: "owns" },
  neighbour: { role: "owns" },
  technician: { role: "owns" },
  reader: { role: "reads" },
  customer: { role: "follows", at: "fjellnett" },
  colleague: { role: "follows", at: "fjellnett" },
  looker: { role: "reads", at: "fjellnett" },
  rival: { role: "follows", at: "kystkraft" },
} as const;
type Who = keyof typeof PEOPLE;
const everybody = Object.keys(PEOPLE) as Who[];

describe.skipIf(!hasDb)("asking for a test", () => {
  interface Ev { who?: Who; params: Record<string, string>; body?: unknown; query: Record<string, string>; status?: number }
  let prisma: PrismaClient;

  async function ask<T = Record<string, unknown>>(file: string, who: Who | undefined, o: { id?: string; body?: unknown; query?: Record<string, string> } = {}): Promise<{ status: number; said: string; got: T }> {
    const handler = (await import(/* @vite-ignore */ join(import.meta.dirname, `../server/api/${file}.ts`))).default as (e: Ev) => Promise<unknown>;
    const event: Ev = { who, params: { id: o.id ?? "" }, body: o.body, query: o.query ?? {} };
    try {
      const got = (await handler(event)) as T;
      return { status: event.status ?? 200, said: "", got };
    } catch (e) {
      if (!(e as Caught).statusCode) throw e;
      return { status: (e as Caught).statusCode, said: (e as Error).message, got: undefined as T };
    }
  }
  const FORM = "test-requests/form.get", LIST = "test-requests/index.get", SEND = "test-requests/index.post";
  const ONE = "test-requests/[id]/index.get", CHANGE = "test-requests/[id]/index.put", DROP = "test-requests/[id]/index.delete";
  const SAY = "test-requests/[id]/message.post", DECLINE = "test-requests/[id]/decline.post", WITHDRAW = "test-requests/[id]/withdraw.post", PLAN = "test-requests/[id]/plan.post";

  const QUESTION = { id: "personal-data", question: "Does it contain personal data?", type: "choice", options: ["No", "Yes"], required: true, for: "everyone" };
  const RULE = { id: "rule", question: "Is there a rule that asks for this test?", type: "long", options: [], required: false, for: "customers" };
  const answered = [{ id: QUESTION.id, question: QUESTION.question, answer: "Yes" }];
  const form = (systems: string[], more: object = {}) => ({ systemIds: systems.map(pid), kind: "web_app", place: "test", worries: "The new login.", answers: answered, send: true, ...more });
  const send = async (who: Who, systems: string[], more: object = {}) => {
    const r = await ask<{ id: string }>(SEND, who, { body: form(systems, more) });
    expect(r.said).toBe("");
    return r.got.id;
  };
  const org = (data: Prisma.OrgSettingsUpdateInput) => prisma.orgSettings.update({ where: { id: "org" }, data });
  const row = (id: string) => prisma.testRequest.findUniqueOrThrow({ where: { id } });
  const plan = (revision: number, more: object = {}) => ({ revision, type: "web_app", startDate: "2027-02-08", endDate: "2027-02-19", leadId: pid("lead"), testerIds: [pid("tester")], ...more });
  const actions = async (id: string) => (await prisma.activityEvent.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" }, select: { action: true } })).map((e) => e.action);
  /** Who gets an answer, and not a refusal. */
  const allowed = async (of: (who: Who) => Promise<{ status: number }>) => {
    const out: Who[] = [];
    for (const who of everybody) if ((await of(who)).status < 300) out.push(who);
    return out;
  };

  beforeAll(async () => {
    const db = await import("@flawtrail/db");
    prisma = db.getPrisma();
    const nitro = {
      prisma,
      collabRooms: { changed: () => undefined, recheck: async () => undefined },
      getRouterParam: (e: Ev, name: string) => e.params[name],
      readBody: async (e: Ev) => e.body,
      getQuery: (e: Ev) => e.query,
      getHeader: () => undefined,
      getRequestIP: () => "198.51.100.7",
      setResponseStatus: (e: Ev, status: number) => void (e.status = status),
      clearEvidenceFiles: async () => undefined,
    };
    const stub = (all: object) => Object.entries(all).forEach(([name, value]) => vi.stubGlobal(name, value));
    stub(nitro);
    // What others need while they load comes first.
    for (const file of ["validate", "admin", "client-ip", "rate-limit", "auth", "access", "customers", "parties", "activity", "insights", "systems", "engagements", "findings", "asking", "leads", "locking", "themes"]) stub(await import(`../server/utils/${file}.ts`));
    const { accountOf, ACCOUNT } = await import("../server/utils/auth");
    const requireUser = async (e: Ev) => (e.who ? accountOf(await prisma.user.findUniqueOrThrow({ where: { id: pid(e.who) }, select: ACCOUNT })) : Promise.reject(refused({ statusCode: 401, statusMessage: "Sign in to continue." })));
    stub({ requireUser });

    await prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org" } });
    await prisma.role.createMany({ data: Object.entries(ROLES).map(([key, permissions]) => ({ id: pid(key), key: pid(key), name: key, permissions })) });
    await prisma.customer.createMany({ data: ["fjellnett", "kystkraft"].map((c, i) => ({ id: pid(c), key: `${"FK"[i]}${RUN}`.toUpperCase(), name: c })) });
    for (const [who, p] of Object.entries(PEOPLE)) {
      await prisma.user.create({
        data: { id: pid(who), email: `${pid(who)}@nordlys.invalid`, name: who, roleId: pid(p.role), customerId: "at" in p ? pid(p.at) : null, ...("for" in p ? { someCustomers: true, worksFor: { create: { customerId: pid(p.for) } } } : {}) },
      });
    }
    const system = (name: string, customer: string | null, owners: { userId: string; role: string }[] = []) => prisma.system.create({ data: { id: pid(name), key: `${name.slice(0, 2)}${RUN}`.toUpperCase(), name, customerId: customer && pid(customer), owners: { create: owners } } });
    await system("portal", null, [{ userId: pid("owner"), role: "owner" }, { userId: pid("technician"), role: "technical" }]);
    await system("payroll", null, [{ userId: pid("neighbour"), role: "owner" }]);
    await system("meters", "fjellnett");
    await system("billing", "fjellnett");
    await system("turbines", "kystkraft");
  });

  beforeEach(async () => {
    await org({ askOwners: true, askCustomers: true, askQuestions: [QUESTION, RULE], retestMonths: null, retestRemindWeeks: 8 });
    await prisma.counter.deleteMany();
    await prisma.testRequest.deleteMany();
    await prisma.engagement.deleteMany({ where: { createdById: { startsWith: `ask-${RUN}` } } });
    await prisma.system.updateMany({ where: { id: { startsWith: `ask-${RUN}` } }, data: { retestMonths: null, archived: false } });
    const tested = (name: string, systems: string[], customer: string | null, days: number, more: Partial<Prisma.EngagementUncheckedCreateInput> = {}) =>
      prisma.engagement.create({
        data: {
          id: pid(name), code: `T-${RUN}-${name}`, title: name, type: "web_app", status: "delivered", deliveredAt: new Date(Date.now() - days * 86_400_000), customerId: customer && pid(customer), createdById: pid("lead"),
          systems: { create: systems.map((s) => ({ systemId: pid(s) })) }, members: { create: { userId: pid("lead"), role: "lead" } }, ...more,
        },
      });
    await tested("last", ["portal", "payroll"], null, 300, {
      scope: { create: [{ kind: "url", value: "https://portal.nordlys.example", systemId: pid("portal") }, { kind: "url", value: "https://pay.nordlys.example", systemId: pid("payroll") }, { kind: "host", value: "backup.nordlys.example", inScope: false }] },
      checklists: { create: { name: "Web application", items: { create: [{ title: "Sessions end", ref: "A1", status: "pass", note: "Checked by hand.", order: 0 }, { title: "Passwords are hashed", ref: "A2", status: "fail", order: 1 }] } } },
      findings: { create: [["portal", "open"], ["portal", "resolved"], ["portal", "in_progress"], ["payroll", "open"]].map(([s, status], i) => ({ title: `Finding ${i + 1}`, number: i + 1, severity: "high", state: "ready", status, releasedAt: new Date(), systemId: pid(s!) })) },
    });
    await tested("lastmeters", ["meters"], "fjellnett", 200);
  });
  afterAll(async () => {
    const ours = { startsWith: `ask-${RUN}` };
    await prisma.testRequest.deleteMany();
    await prisma.engagement.deleteMany({ where: { createdById: ours } });
    await prisma.system.deleteMany({ where: { id: ours } });
    await prisma.user.deleteMany({ where: { id: ours } });
    await prisma.customer.deleteMany({ where: { id: ours } });
    await prisma.role.deleteMany({ where: { id: ours } });
    await prisma.$disconnect();
    vi.unstubAllGlobals();
  });

  describe("who may ask", () => {
    const opens = (system: string) => allowed((who) => ask(SEND, who, { body: form([system]) }));

    it("is nobody but those who plan tests until an administrator says so", async () => {
      await org({ askOwners: false, askCustomers: false });
      expect(await allowed((who) => ask(FORM, who))).toEqual(["lead", "second", "partner"]);
      expect(await opens("portal")).toEqual(["lead", "second"]);
      expect(await opens("meters")).toEqual(["lead", "second", "partner"]);
      expect((await ask(FORM, undefined)).status).toBe(401);
    });

    it("is owners for the systems they own, and people at a customer for that company's", async () => {
      expect(await opens("portal")).toEqual(["lead", "second", "owner"]);
      expect(await opens("payroll")).toEqual(["lead", "second", "neighbour"]);
      expect(await opens("meters")).toEqual(["lead", "second", "partner", "customer", "colleague"]);
      expect(await opens("turbines")).toEqual(["lead", "second", "rival"]);
      await org({ askOwners: false });
      expect(await opens("portal")).toEqual(["lead", "second"]);
      expect(await opens("meters")).toContain("customer");
      await org({ askOwners: true, askCustomers: false });
      expect(await opens("meters")).toEqual(["lead", "second", "partner"]);
    });

    it("lists only systems they can ask about, and says the same about one that isn't there", async () => {
      const listed = async (who: Who) => (await ask<{ systems: { id: string }[] }>(FORM, who)).got.systems.map((s) => s.id.replace(`ask-${RUN}-`, "")).sort();
      expect(await listed("owner")).toEqual(["portal"]);
      expect(await listed("technician")).toEqual([]);
      expect(await listed("customer")).toEqual(["billing", "meters"]);
      expect(await listed("partner")).toEqual(["billing", "meters"]);
      const foreign = await ask(SEND, "customer", { body: form(["turbines"]) });
      const missing = await ask(SEND, "customer", { body: form(["nowhere"]) });
      expect([foreign.status, foreign.said]).toEqual([missing.status, missing.said]);
      await prisma.system.update({ where: { id: pid("portal") }, data: { archived: true } });
      expect(await listed("owner")).toEqual([]);
    });

    it("can also ask for one that isn't in Flawtrail yet, which is then their own company's", async () => {
      const id = await send("customer", [], { newSystems: ["Outage map"] });
      expect(await row(id)).toMatchObject({ customerId: pid("fjellnett"), newSystems: ["Outage map"] });
      expect((await row(await send("owner", [], { newSystems: ["Intranet"] }))).customerId).toBeNull();
      // Whoever plans for some customers only has to say which one.
      expect((await ask(SEND, "partner", { body: form([], { newSystems: ["Outage map"] }) })).status).toBe(400);
      expect((await ask(SEND, "lead", { body: form(["portal", "meters"]) })).said).toContain("different customers");
    });

    it("includes how the form looks for whoever decides what it asks, but nothing is sent from that", async () => {
      expect((await ask<{ systems: unknown[] }>(FORM, "lead", { query: { preview: "1" } })).status).toBe(200);
      await org({ askOwners: false });
      expect((await ask(FORM, "owner", { query: { preview: "1" } })).status).toBe(403);
    });
  });

  describe("what the form says", () => {
    it("has to be whole when it is sent, and may be half done as a draft", async () => {
      const wrong = async (more: object) => (await ask(SEND, "owner", { body: form(["portal"], more) })).said;
      expect(await wrong({ systemIds: [] })).toBe("Choose what to test.");
      expect(await wrong({ kind: "" })).toBe("Choose the type of test.");
      expect(await wrong({ place: "" })).toBe("Choose the location.");
      expect(await wrong({ answers: [] })).toContain("Does it contain personal data?");
      expect(await wrong({ answers: [{ ...answered[0], answer: "Maybe" }] })).toContain("Choose one of the answers");
      expect(await wrong({ readyFrom: "2099-03-01", neededBy: "2099-02-01" })).toContain("before the system is ready");
      expect(await wrong({ neededBy: "2020-01-01" })).toContain("has passed");
      expect((await ask(SEND, "owner", { body: form(["portal"], { worries: "x".repeat(4001) }) })).status).toBe(400);
      expect(await prisma.testRequest.count()).toBe(0);
      const draft = await ask<{ id: string }>(SEND, "owner", { body: { send: false, worries: "Not sure yet" } });
      expect(draft.status).toBe(201);
      expect(await row(draft.got.id)).toMatchObject({ state: "draft", worries: "Not sure yet", sentAt: null });
      expect(await actions(draft.got.id)).toEqual([]);
    });

    it("keeps the words of a question as they were, and asks again when they changed meanwhile", async () => {
      const id = await send("owner", ["portal"]);
      await org({ askQuestions: [{ ...QUESTION, question: "Is it free of personal data?" }] });
      expect((await ask<{ answers: unknown }>(ONE, "lead", { id })).got.answers).toEqual(answered);
      const late = await ask(SEND, "owner", { body: form(["portal"]) });
      expect([late.status, late.said]).toEqual([409, "The questions changed while you were writing. Review them again."]);
    });

    it("asks customers what is for them, and nobody else", async () => {
      const asked = async (who: Who) => (await ask<{ questions: { id: string }[] }>(FORM, who)).got.questions.map((q) => q.id);
      expect(await asked("customer")).toEqual(["personal-data", "rule"]);
      expect(await asked("owner")).toEqual(["personal-data"]);
    });

    it("names only somebody who can know of the system as the contact", async () => {
      expect((await ask(SEND, "customer", { body: form(["meters"], { contactId: pid("rival") }) })).status).toBe(400);
      expect((await ask(SEND, "customer", { body: form(["meters"], { contactId: pid("colleague") }) })).status).toBe(201);
      expect((await ask(SEND, "owner", { body: form(["portal"], { contactId: pid("customer") }) })).status).toBe(400);
      expect((await ask(SEND, "owner", { body: form(["portal"], { contactId: pid("technician") }) })).status).toBe(201);
    });

    it("can't be sent without end", async () => {
      const data = { askedById: pid("owner"), state: "waiting", systemIds: [pid("portal")] };
      await prisma.testRequest.createMany({ data: Array.from({ length: 20 }, () => data) });
      expect((await ask(SEND, "owner", { body: form(["portal"]) })).said).toContain("20 of your test requests are already waiting");
      await prisma.testRequest.updateMany({ data: { state: "draft" } });
      expect((await ask(SEND, "owner", { body: { send: false } })).said).toContain("already have 10 drafts");
      expect((await ask(SEND, "owner", { body: form(["portal"]) })).status).toBe(201);
    });
  });

  describe("who sees it", () => {
    it("is whoever asked and whoever plans tests there, and for everybody else it doesn't exist", async () => {
      const own = await send("owner", ["portal"], { contactId: pid("technician") });
      const theirs = await send("customer", ["meters"], { contactId: pid("colleague") });
      expect(await allowed((who) => ask(ONE, who, { id: own }))).toEqual(["lead", "second", "owner"]);
      expect(await allowed((who) => ask(ONE, who, { id: theirs }))).toEqual(["lead", "second", "partner", "customer"]);
      for (const [file, body] of [[ONE, {}], [CHANGE, form(["turbines"])], [SAY, { from: "asker", text: "Hello" }], [DECLINE, { reason: "No" }], [WITHDRAW, {}], [PLAN, plan(1)], [DROP, {}]] as const) {
        for (const who of ["rival", "neighbour", "reader", "tester", "hired", "colleague"] as const) expect(await ask(file, who, { id: theirs, body }), `${file} ${who}`).toMatchObject({ status: 404, said: "That request doesn't exist or was deleted." });
      }
      const listed = async (who: Who, side: string) => (await ask<{ total: number }>(LIST, who, { query: { side } })).got.total;
      expect(await Promise.all(["lead", "partner", "tester", "customer", "rival"].map((w) => listed(w as Who, "team")))).toEqual([2, 1, 0, 0, 0]);
      expect(await Promise.all(["owner", "customer", "colleague", "lead", "rival"].map((w) => listed(w as Who, "mine")))).toEqual([1, 1, 0, 0, 0]);
    });

    it("is nobody but whoever writes it while it is a draft", async () => {
      const { got } = await ask<{ id: string }>(SEND, "owner", { body: { ...form(["portal"]), send: false } });
      expect(await allowed((who) => ask(ONE, who, { id: got.id }))).toEqual(["owner"]);
      expect((await ask(DROP, "lead", { id: got.id })).status).toBe(404);
      expect((await ask(DROP, "owner", { id: got.id })).status).toBe(200);
      expect(await prisma.testRequest.count()).toBe(0);
    });

    it("is the technical contact too once it is planned, without what was written about it", async () => {
      const id = await send("customer", ["meters"], { contactId: pid("colleague") });
      expect((await ask(ONE, "colleague", { id })).status).toBe(404);
      expect((await ask(PLAN, "lead", { id, body: plan(1) })).status).toBe(200);
      const { got } = await ask<{ worries: string; answers: unknown[]; engagement: object; title: string }>(ONE, "colleague", { id });
      expect(got).toMatchObject({ title: "meters", worries: "", answers: [], messages: [], engagement: { id: null, code: null, start: "2027-02-08", end: "2027-02-19", lead: { name: "lead" } } });
      expect((await ask(ONE, "rival", { id })).status).toBe(404);
    });

    it("stays in the list of whoever asked until the report is there, and lets both sides reach each other", async () => {
      const id = await send("customer", ["meters"], { contactId: pid("colleague") });
      const listed = async (who: Who, query: Record<string, string>) => (await ask<{ items: { id: string; mine: boolean }[] }>(LIST, who, { query })).got.items.filter((r) => r.id === id).map((r) => r.mine);
      const { contactScope } = (await import("@flawtrail/db")).access;
      const { accountOf, ACCOUNT } = await import("../server/utils/auth");
      const reaches = async (who: Who, whom: Who) => {
        const viewer = accountOf(await prisma.user.findUniqueOrThrow({ where: { id: pid(who) }, select: ACCOUNT }));
        return (await prisma.user.count({ where: { AND: [{ id: pid(whom) }, await contactScope(viewer)] } })) === 1;
      };
      const lead = pid("second");
      expect(await reaches("customer", "second")).toBe(false);
      expect((await ask(PLAN, "lead", { id, body: plan(1, { leadId: lead, testerIds: [] }) })).said).toBe("");

      expect(await listed("customer", { side: "mine" })).toEqual([true]);
      expect(await listed("colleague", { side: "mine" })).toEqual([false]);
      expect(await listed("lead", { side: "team" })).toEqual([]);
      expect([await reaches("customer", "second"), await reaches("colleague", "second"), await reaches("looker", "second"), await reaches("rival", "second")]).toEqual([true, true, false, false]);

      const { engagementId } = await row(id);
      await prisma.engagement.update({ where: { id: engagementId! }, data: { status: "closed" } });
      expect(await listed("customer", { side: "mine" })).toEqual([]);
      expect(await listed("customer", { side: "mine", decided: "1" })).toEqual([true]);
    });

    it("ends for whoever leaves the customer it belongs to", async () => {
      const id = await send("customer", ["meters"]);
      await prisma.user.update({ where: { id: pid("customer") }, data: { customerId: pid("kystkraft") } });
      expect((await ask(ONE, "customer", { id })).status).toBe(404);
      await prisma.user.update({ where: { id: pid("customer") }, data: { customerId: pid("fjellnett") } });
    });
  });

  describe("back and forth", () => {
    it("goes from the team to whoever asked and back, with the words of both", async () => {
      const id = await send("owner", ["portal"]);
      expect((await ask(SAY, "owner", { id, body: { from: "asker", text: "Any news?" } })).status).toBe(409);
      expect((await ask(SAY, "owner", { id, body: { from: "team", text: "Which one?" } })).status).toBe(403);
      expect((await ask(SAY, "lead", { id, body: { from: "team", text: "Which environment?" } })).status).toBe(200);
      expect((await row(id)).state).toBe("question");
      const [listed] = (await ask<{ items: { question: string }[] }>(LIST, "owner", { query: { side: "mine" } })).got.items;
      expect(listed!.question).toBe("Which environment?");
      expect((await ask(SAY, "lead", { id, body: { from: "asker", text: "The test one." } })).status).toBe(403);
      expect((await ask(SAY, "owner", { id, body: { from: "asker", text: "The test one." } })).status).toBe(200);
      expect(await row(id)).toMatchObject({ state: "waiting", news: "answered", revision: 2 });
      const { got } = await ask<{ messages: { from: string; by: string; text: string }[] }>(ONE, "owner", { id });
      expect(got.messages.map(({ from, by, text }) => [from, by, text])).toEqual([["team", "lead", "Which environment?"], ["asker", "owner", "The test one."]]);
      expect(await actions(id)).toEqual(["asked_for_test", "asked_back", "answered_back"]);
      // What was said stays out of the log.
      expect(JSON.stringify(await prisma.activityEvent.findMany({ where: { entityId: id } }))).not.toMatch(/environment|test one|new login/i);
    });

    it("lets whoever asked change it, and only them, until it is decided", async () => {
      const id = await send("owner", ["portal"]);
      expect((await ask(CHANGE, "lead", { id, body: form(["portal"]) })).status).toBe(404);
      await ask(SAY, "lead", { id, body: { from: "team", text: "Which environment?" } });
      expect((await ask(CHANGE, "owner", { id, body: form(["portal"], { place: "both" }) })).status).toBe(200);
      expect(await row(id)).toMatchObject({ state: "waiting", news: "changed", place: "both", revision: 2 });
      expect((await ask(CHANGE, "owner", { id, body: { ...form(["portal"]), send: false } })).status).toBe(409);
      expect((await ask(WITHDRAW, "lead", { id })).status).toBe(403);
      expect((await ask(WITHDRAW, "owner", { id })).status).toBe(200);
      expect((await ask(CHANGE, "owner", { id, body: form(["portal"]) })).status).toBe(409);
      expect((await ask(PLAN, "lead", { id, body: plan(2) })).status).toBe(409);
    });

    it("needs a reason to decline, which the person who asked reads", async () => {
      const id = await send("customer", ["meters"]);
      expect((await ask(DECLINE, "lead", { id, body: { reason: " " } })).status).toBe(400);
      expect((await ask(DECLINE, "customer", { id, body: { reason: "No" } })).status).toBe(403);
      expect((await ask(DECLINE, "partner", { id, body: { reason: "It is replaced in May." } })).status).toBe(200);
      expect((await ask(ONE, "customer", { id })).got).toMatchObject({ state: "declined", reason: "It is replaced in May.", can: { change: false, withdraw: false, answer: false } });
      expect((await ask(DECLINE, "lead", { id, body: { reason: "Twice" } })).status).toBe(409);
    });
  });

  describe("planning it", () => {
    it("makes one engagement of it, with the team, the days and the systems", async () => {
      const id = await send("owner", ["portal"]);
      expect((await ask(PLAN, "owner", { id, body: plan(1) })).status).toBe(403);
      const { got } = await ask<{ id: string; code: string }>(PLAN, "lead", { id, body: plan(1, { testerIds: [pid("tester"), pid("hired"), pid("lead")] }) });
      const e = await prisma.engagement.findUniqueOrThrow({ where: { id: got.id }, include: { members: true, systems: true, scope: true, checklists: true } });
      expect(e).toMatchObject({ title: "portal", status: "planned", type: "web_app", customerId: null, summary: "", earlierId: null, scope: [], checklists: [] });
      expect([e.startDate, e.endDate].map((d) => d!.toISOString().slice(0, 10))).toEqual(["2027-02-08", "2027-02-19"]);
      expect(e.members.map((m) => [m.userId, m.role]).sort()).toEqual([[pid("hired"), "tester"], [pid("lead"), "lead"], [pid("tester"), "tester"]]);
      expect(e.systems.map((s) => s.systemId)).toEqual([pid("portal")]);
      expect(await actions(id)).toEqual(["asked_for_test", "planned_test_request"]);
      // The owner reads the days, and can't open what isn't delivered yet.
      expect((await ask(ONE, "owner", { id })).got).toMatchObject({ state: "planned", engagement: { id: null, code: null, start: "2027-02-08", end: "2027-02-19", lead: { name: "lead" } } });
      expect((await ask(ONE, "lead", { id })).got).toMatchObject({ engagement: { id: got.id, code: got.code } });
      await prisma.engagement.update({ where: { id: got.id }, data: { status: "delivered", deliveredAt: new Date() } });
      expect((await ask(ONE, "owner", { id })).got).toMatchObject({ engagement: { id: got.id, code: got.code } });
    });

    it("makes only one when two people do it at the same time", async () => {
      const id = await send("owner", ["portal"]);
      const before = await prisma.engagement.count();
      const both = await Promise.all([ask(PLAN, "lead", { id, body: plan(1) }), ask(PLAN, "second", { id, body: plan(1) }), ask(PLAN, "lead", { id, body: plan(1) })]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      expect(await prisma.engagement.count()).toBe(before + 1);
    });

    it("is refused when whoever asked changed it meanwhile", async () => {
      const id = await send("owner", ["portal"]);
      await ask(CHANGE, "owner", { id, body: form(["portal"], { worries: "Something else" }) });
      expect((await ask(PLAN, "lead", { id, body: plan(1) })).status).toBe(409);
      expect((await ask(PLAN, "lead", { id, body: plan(2) })).status).toBe(200);
    });

    it("wants days, and people who work for that customer", async () => {
      const id = await send("customer", ["meters"]);
      for (const [more, said] of [[{ startDate: null }, "Choose the dates of the test."], [{ endDate: "2027-02-01" }, "The testing window ends before it starts."], [{ leadId: pid("customer") }, "Choose an active person with access to fjellnett as lead."], [{ testerIds: [pid("colleague")] }, "One of the testers is no longer active or doesn't have access to this customer."]] as const) {
        const r = await ask(PLAN, "lead", { id, body: plan(1, more) });
        expect([r.status, r.said]).toEqual([400, expect.stringContaining(said)]);
      }
      expect((await row(id)).state).toBe("waiting");
      expect((await ask(PLAN, "partner", { id, body: plan(1) })).status).toBe(200);
    });

    it("brings along what is ticked, and nothing of a system that isn't asked about", async () => {
      const id = await send("owner", ["portal"], { earlierId: pid("last") });
      const { got: read } = await ask<{ before: { code: string; open: number; scope: unknown[]; checklists: unknown[] } }>(ONE, "lead", { id });
      expect(read.before).toMatchObject({ code: `T-${RUN}-last`, open: 2 });
      expect(read.before.scope).toHaveLength(2);
      const { got } = await ask<{ id: string }>(PLAN, "lead", { id, body: plan(1, { bring: { scope: true, checklists: true, findings: true } }) });
      const e = await prisma.engagement.findUniqueOrThrow({ where: { id: got.id }, include: { scope: { orderBy: { order: "asc" } }, checklists: { include: { items: { orderBy: { order: "asc" } } } }, findings: true } });
      expect(e.scope.map((s) => [s.value, s.inScope])).toEqual([["https://portal.nordlys.example", true], ["backup.nordlys.example", false]]);
      expect(e.checklists.map((c) => [c.name, c.items.map((i) => [i.ref, i.status, i.note])])).toEqual([["Web application", [["A1", "untested", ""], ["A2", "untested", ""]]]]);
      // Open findings stay where they are, and are listed.
      expect(e.findings).toEqual([]);
      expect(e.earlierId).toBe(pid("last"));
    });

    it("lists what was still open, also after it is fixed, and only counts what somebody can't open", async () => {
      const id = await send("owner", ["portal"], { earlierId: pid("last") });
      const { got } = await ask<{ id: string }>(PLAN, "lead", { id, body: plan(1, { testerIds: [pid("hired")], bring: { findings: true } }) });
      const last = async (who: Who) => (await ask<{ lastTime: { id: string | null; findings: { title: string; status: string }[]; more: number } }>("engagements/[id]/index.get", who, { id: got.id })).got.lastTime;
      expect((await last("lead")).findings.map((f) => f.title)).toEqual(["Finding 1", "Finding 3"]);
      expect(await last("hired")).toMatchObject({ id: null, findings: [], more: 2 });
      await prisma.finding.updateMany({ where: { engagementId: pid("last"), number: 1 }, data: { status: "resolved", statusChangedAt: new Date(Date.now() + 1000) } });
      expect((await last("lead")).findings.map((f) => [f.title, f.status])).toEqual([["Finding 1", "resolved"], ["Finding 3", "in_progress"]]);
      // Locked away since: nothing in it can be listed, and it says so.
      const kept = await prisma.finding.findMany({ where: { engagementId: pid("last") } });
      await prisma.lockedFinding.createMany({ data: kept.map(({ id, engagementId, number, severity, state, status, systemId, releasedAt, createdAt }) => ({ id, engagementId, number, severity, state, status, systemId, releasedAt, createdAt })) });
      await prisma.finding.deleteMany({ where: { engagementId: pid("last") } });
      await prisma.engagement.update({ where: { id: pid("last") }, data: { summary: "", subtitle: "", lock: "locked" } });
      expect(await last("lead")).toMatchObject({ code: `T-${RUN}-last`, locked: true, findings: [], more: 0 });
      const next = await send("owner", ["portal"], { earlierId: pid("last") });
      expect((await ask(ONE, "lead", { id: next })).got).toMatchObject({ before: { locked: true, open: 1 } });
      // What was asked for is on the engagement, for the team.
      expect((await ask("engagements/[id]/index.get", "hired", { id: got.id })).got).toMatchObject({ asked: { id: null, worries: "The new login.", askedBy: { name: "owner" } } });
    });

    it("waits for the team again when the engagement is deleted", async () => {
      const id = await send("owner", ["portal"]);
      const { got } = await ask<{ id: string }>(PLAN, "lead", { id, body: plan(1) });
      expect((await ask("engagements/[id]/index.delete", "lead", { id: got.id })).status).toBe(200);
      expect(await row(id)).toMatchObject({ state: "waiting", engagementId: null, decidedById: null });
    });
  });

  describe("when a system goes to another customer", () => {
    it("takes what was asked about it along, and out of a request about others too", async () => {
      const alone = await send("customer", ["billing"]);
      const both = await send("customer", ["billing", "meters"]);
      await prisma.$transaction(async (tx) => {
        await tx.system.update({ where: { id: pid("billing") }, data: { customerId: pid("kystkraft") } });
        await (globalThis as unknown as { moveAsks: (tx: unknown, ids: string[], to: string) => Promise<void> }).moveAsks(tx, [pid("billing")], pid("kystkraft"));
      });
      expect(await row(alone)).toMatchObject({ customerId: pid("kystkraft"), systemIds: [pid("billing")] });
      expect(await row(both)).toMatchObject({ customerId: pid("fjellnett"), systemIds: [pid("meters")] });
      expect((await ask(ONE, "customer", { id: alone })).status).toBe(404);
      expect((await ask<{ title: string }>(ONE, "customer", { id: both })).got.title).toBe("meters");
      expect((await ask(ONE, "partner", { id: alone })).status).toBe(404);
      await prisma.system.update({ where: { id: pid("billing") }, data: { customerId: pid("fjellnett") } });
    });
  });

  describe("testing again", () => {
    const again = (who: Who, engagement: string, system?: string) => ask<{ values: { systemIds: string[]; kind: string; earlierId: string; contactId: string | null; place: string; answers: unknown[] }; last: object }>(FORM, who, { query: { again: pid(engagement), ...(system ? { system: pid(system) } : {}) } });

    it("fills the form in from the last test, with what this person can see of it", async () => {
      const { got } = await again("owner", "last");
      expect(got.values).toMatchObject({ systemIds: [pid("portal")], kind: "web_app", earlierId: pid("last"), contactId: pid("technician"), place: "", answers: [] });
      expect(got.last).toMatchObject({ code: `T-${RUN}-last`, findings: { total: 3, fixed: 1, open: 2 }, scope: { in: 1, out: 1 } });
      expect((await again("lead", "last")).got.last).toMatchObject({ findings: { total: 4, fixed: 1, open: 3 } });
      expect((await again("lead", "last", "payroll")).got.values.systemIds).toEqual([pid("payroll")]);
    });

    it("doesn't say that a test somebody can't see is there", async () => {
      const foreign = await again("rival", "lastmeters");
      const missing = await again("rival", "nothing");
      expect([foreign.status, foreign.said]).toEqual([missing.status, missing.said]);
      expect(foreign.status).toBe(404);
      expect((await again("customer", "last")).status).toBe(404);
      expect((await again("customer", "lastmeters")).status).toBe(200);
      // Nor when it is sent along.
      expect((await row(await send("rival", ["turbines"], { earlierId: pid("lastmeters") }))).earlierId).toBeNull();
    });

    it("fills in how the same person asked before, and not what a colleague wrote", async () => {
      await send("customer", ["meters"], { place: "production", contactId: pid("colleague") });
      expect((await again("customer", "lastmeters")).got.values).toMatchObject({ place: "production", contactId: pid("colleague"), answers });
      expect((await again("colleague", "lastmeters")).got.values).toMatchObject({ place: "", contactId: null, answers: [] });
    });
    const answers = answered;

    it("comes up on the system and the engagement when it is time, and not while somebody is on it", async () => {
      const state = async (who: Who) => (await ask<{ tested: { again: string | null; months: number; last: { code: string } | null } }>("systems/[id]/index.get", who, { id: pid("portal") })).got.tested;
      expect(await state("owner")).toMatchObject({ again: null, months: 0, last: { code: `T-${RUN}-last` } });
      await org({ retestMonths: 12 });
      expect(await state("owner")).toMatchObject({ again: null, months: 12 });
      await prisma.system.update({ where: { id: pid("portal") }, data: { retestMonths: 11 } });
      expect(await state("owner")).toMatchObject({ again: "soon", months: 11 });
      const on = async (who: Who) => (await ask<{ again: { may: boolean; due: { name: string }[] } }>("engagements/[id]/index.get", who, { id: pid("last") })).got.again;
      expect(await on("owner")).toMatchObject({ may: true, due: [{ name: "portal", state: "soon" }] });
      expect(await on("tester")).toMatchObject({ may: false, due: [{ name: "portal" }] });
      await send("owner", ["portal"]);
      expect((await state("owner")).again).toBeNull();
      await prisma.testRequest.deleteMany();
      await prisma.system.update({ where: { id: pid("portal") }, data: { retestMonths: 0 } });
      expect(await state("owner")).toMatchObject({ again: null, months: 0 });
    });
  });
});
