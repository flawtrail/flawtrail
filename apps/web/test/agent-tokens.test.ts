import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenRight } from "@flawtrail/core";
import type { PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// What a token of an agent may do and where, tried the way somebody would who
// wants more of it: from the row in the database to the finding or engagement it
// makes. Against a real PostgreSQL in a database of its own; skipped without
// DATABASE_URL.

await testDatabase("_agent_tokens_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

// As on a server that doesn't know its own address: every token works there too.
vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { addComment, agentCreateEngagement, agentImport, agentReadFinding, engagementBrief, listEngagementsFor, logNote, reportToInbox, submitFinding } = utils as typeof import("../server/utils/agent");
const { agentCommentSchema, agentFindingSchema, agentImportSchema, agentLogSchema, agentNewEngagementSchema, agentNoteSchema, agentReportSchema } = utils as typeof import("../server/utils/agent-tools");
const { agentLogActivity, agentReadLog } = utils as typeof import("../server/utils/activity-log");
const { ACCOUNT, accountOf, agentOfToken } = utils as typeof import("../server/utils/auth");
const { checkToken, issueToken, newTokenSchema } = utils as typeof import("../server/utils/agent-tokens");
type Agent = Parameters<typeof addComment>[0];

const PLANNER = ["findings.write", "engagements.manage", "agents.manage"];

describe.skipIf(!hasDb)("a token of an agent", () => {
  let prisma: PrismaClient;
  let shop: string;
  let bank: string;
  let nextToken = 0;

  const engagement = (code: string, more: object = {}) => prisma.engagement.create({ data: { code, title: `Test ${code}`, type: "web_app", status: "active", createdById: "aisha", members: { create: [{ userId: "aisha", role: "lead" }, { userId: "recon", role: "agent" }] }, ...more } });
  const finding = (engagementId: string) => prisma.finding.create({ data: { engagementId, title: "Orders of others", severity: "high", state: "draft", createdById: "aisha" } });
  /** The agent, as a request with a new token of it is. */
  const withToken = async (rights: TokenRight[], onlyIn?: string[], more: object = {}): Promise<Agent & { again: () => Promise<Agent | null> }> => {
    const n = ++nextToken;
    const row = await prisma.apiToken.create({ data: { name: `t${n}`, prefix: "sk_", tokenHash: `hash-${n}`, userId: "recon", rights, everywhere: !onlyIn, engagementIds: onlyIn ?? [], ...more } });
    const again = async () => agentOfToken(await prisma.apiToken.findUniqueOrThrow({ where: { id: row.id }, include: { user: { select: ACCOUNT } } }));
    return { ...(await again())!, again };
  };
  const person = async (id: string) => accountOf(await prisma.user.findUniqueOrThrow({ where: { id }, select: ACCOUNT }));
  const account = (id: string) => prisma.user.findUniqueOrThrow({ where: { id }, select: ACCOUNT });
  const make = (agent: Agent, more: object = {}) => agentCreateEngagement(agent, agentNewEngagementSchema.parse({ title: "Customer portal", type: "web_app", ...more }));

  beforeAll(async () => {
    prisma = (await import("@flawtrail/db")).getPrisma();
    vi.stubGlobal("prisma", prisma);
  });
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE "User", "Role", "Engagement", "Finding", "Customer", "OrgSettings", "Counter", "InboxItem" CASCADE`;
    const role = (id: string, permissions: string[]) => prisma.role.create({ data: { id, key: id, name: id, permissions } });
    await role("planner", PLANNER);
    await role("tester", ["findings.write", "agents.manage"]);
    await role("agent", ["agent.submit", "imports.run"]);
    const user = (id: string, roleId: string, more: object = {}) => prisma.user.create({ data: { id, email: `${id}@fjord.example`, name: id[0]!.toUpperCase() + id.slice(1), roleId, ...more } });
    await user("aisha", "planner");
    await user("jonas", "tester");
    await user("recon", "agent", { kind: "agent", ownerId: "aisha" });
    shop = (await engagement("PT-26-001")).id;
    bank = (await engagement("PT-26-002")).id;
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe("does only what was chosen for it", () => {
    const DO: Record<Exclude<TokenRight, "engagements">, ((agent: Agent, findingId: string) => Promise<unknown>)[]> = {
      findings: [
        (a) => submitFinding(a, shop, agentFindingSchema.parse({ title: "Open redirect" })),
        (a, f) => addComment(a, f, agentCommentSchema.parse({ text: "Again" })),
        (a) => reportToInbox(a, agentReportSchema.parse({ title: "Open Redis" })),
      ],
      log: [(a) => logNote(a, shop, agentNoteSchema.parse({ body: "Looked at sign-in" })), (a) => agentLogActivity(a, shop, agentLogSchema.parse({ entries: [{ startedAt: "2026-12-04T13:05:10Z", tool: "nmap", target: "shop.example" }] }))],
      imports: [(a) => agentImport(a, shop, agentImportSchema.parse({ fileName: "scan.jsonl", content: '{"template-id":"x","info":{"name":"X","severity":"low"},"host":"https://shop.example","matched-at":"https://shop.example"}' }))],
    };
    const RIGHTS = Object.keys(DO) as (keyof typeof DO)[];

    it.each(RIGHTS)("%s, and none of the others", async (right) => {
      const agent = await withToken([right]);
      const f = await finding(shop);
      for (const other of RIGHTS) {
        for (const act of DO[other]) {
          if (other === right) await act(agent, f.id);
          else await expect(act(agent, f.id), other).rejects.toMatchObject({ statusCode: 403 });
        }
      }
      await expect(make(agent)).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("may not make engagements") });
    });

    it("reads with every one, and nothing more without a right", async () => {
      const agent = await withToken([]);
      const f = await finding(shop);
      expect(await agentReadFinding(agent, f.id)).toMatchObject({ id: f.id });
      for (const acts of Object.values(DO)) for (const act of acts) await expect(act(agent, f.id)).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("read-only") });
      await expect(make(agent)).rejects.toMatchObject({ statusCode: 403 });
      expect(await prisma.engagement.count()).toBe(2);
    });

    it("can finish an entry in the log only when it may write there", async () => {
      await agentLogActivity(await withToken(["log"]), shop, agentLogSchema.parse({ entries: [{ startedAt: "2026-12-04T13:05:10Z", tool: "nmap" }] }));
      const own = async (rights: TokenRight[]) => (await agentReadLog(await withToken(rights), shop, { limit: 50 })).entries.map((e) => e.own);
      expect([await own(["log"]), await own(["findings"])]).toEqual([[true], [false]]);
    });

    it("ignores a right that nobody knows", async () => {
      expect((await withToken(["findings", "admin" as TokenRight])).rights).toEqual(["findings"]);
    });

    it("does nothing any more once it is revoked or over, or its agent is off", async () => {
      expect(await (await withToken(["findings"])).again()).not.toBeNull();
      await expect(withToken(["findings"], undefined, { revokedAt: new Date() }).then((a) => a.again())).resolves.toBeNull();
      await expect(withToken(["findings"], undefined, { expiresAt: new Date(Date.now() - 1000) }).then((a) => a.again())).resolves.toBeNull();
      const { again } = await withToken(["findings"]);
      await prisma.user.update({ where: { id: "recon" }, data: { isActive: false } });
      expect(await again()).toBeNull();
    });
  });

  describe("that was limited", () => {
    it("opens those engagements, and for the others it is as if they weren't there", async () => {
      const agent = await withToken(["findings", "log", "imports"], [shop]);
      const [mine, theirs] = [await finding(shop), await finding(bank)];
      expect((await listEngagementsFor(agent, true)).map((e) => e.id)).toEqual([shop]);
      expect(await agentReadFinding(agent, mine.id)).toMatchObject({ id: mine.id });
      await submitFinding(agent, shop, agentFindingSchema.parse({ title: "Open redirect" }));
      const missing = { statusCode: 404 };
      await expect(engagementBrief(agent, bank)).rejects.toMatchObject(missing);
      await expect(agentReadFinding(agent, theirs.id)).rejects.toMatchObject(missing);
      await expect(addComment(agent, theirs.id, agentCommentSchema.parse({ text: "Hi" }))).rejects.toMatchObject(missing);
      await expect(submitFinding(agent, bank, agentFindingSchema.parse({ title: "X" }))).rejects.toMatchObject(missing);
      await expect(agentReadLog(agent, bank, { limit: 50 })).rejects.toMatchObject(missing);
      expect((await listEngagementsFor(await withToken([]), true)).map((e) => e.id).sort()).toEqual([shop, bank].sort());
    });

    it("never opens more than its agent does", async () => {
      const agent = await withToken(["findings"], [shop, bank]);
      await prisma.engagementMember.delete({ where: { engagementId_userId: { engagementId: shop, userId: "recon" } } });
      expect((await listEngagementsFor(agent, true)).map((e) => e.id)).toEqual([bank]);
      await expect(engagementBrief(agent, shop)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("opens nothing when nothing is chosen", async () => {
      expect(await listEngagementsFor(await withToken(["findings"], []), true)).toEqual([]);
    });

    it("opens what it made itself, and no other token of the agent that is limited does", async () => {
      const [agent, other] = [await withToken(["engagements"], [shop]), await withToken(["engagements"], [shop])];
      const { engagementId } = await make(agent);
      expect((await listEngagementsFor((await agent.again())!)).map((e) => e.id).sort()).toEqual([shop, engagementId].sort());
      expect((await listEngagementsFor((await other.again())!)).map((e) => e.id)).toEqual([shop]);
    });
  });

  describe("that may make engagements", () => {
    it("makes them for whoever looks after the agent: they lead it, and the agent is on the team", async () => {
      const agent = await withToken(["engagements"]);
      const made = await make(agent, { scope: [{ kind: "url", value: "https://portal.example" }] });
      expect(made).toMatchObject({ lead: "Aisha", status: "planned", message: expect.stringContaining("Show Aisha the scope") });
      expect(made.audit).toMatchObject({ action: "created_engagement", engagementId: made.engagementId });
      expect(made.audit).not.toHaveProperty("actor");
      expect(made.url).toBe(`/engagements/${made.engagementId}`);
      expect(await prisma.engagement.findUnique({ where: { id: made.engagementId }, include: { members: { orderBy: { role: "asc" } }, scope: true } })).toMatchObject({
        createdById: "recon",
        members: [{ userId: "recon", role: "agent" }, { userId: "aisha", role: "lead" }],
        scope: [{ value: "https://portal.example", inScope: true }],
      });
      // It may make one, and that is all it may do there.
      await expect(submitFinding(agent, made.engagementId, agentFindingSchema.parse({ title: "X" }))).rejects.toMatchObject({ statusCode: 403 });
      await expect(make(agent)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining(made.code) });
    });

    it("says what to do when nobody could lead it", async () => {
      const agent = await withToken(["engagements"]);
      const refused = async (part: string) => expect(make(agent)).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining(part) });
      await prisma.user.update({ where: { id: "recon" }, data: { ownerId: null } });
      await refused("Nobody looks after this agent");
      await prisma.user.update({ where: { id: "recon" }, data: { ownerId: "jonas" } });
      await refused("Jonas looks after this agent and can't plan engagements");
      await prisma.user.update({ where: { id: "recon" }, data: { ownerId: "aisha" } });
      await prisma.user.update({ where: { id: "aisha" }, data: { isActive: false } });
      await refused("Aisha looks after this agent and can't plan engagements");
      expect(await prisma.engagement.count()).toBe(2);
      await prisma.user.update({ where: { id: "aisha" }, data: { isActive: true } });
      await make(agent);
    });

    it("reaches the customers that person is let in to, and no others", async () => {
      const [nord, vest] = [await prisma.customer.create({ data: { key: "NORD", name: "Nord Bank" } }), await prisma.customer.create({ data: { key: "VEST", name: "Vest Energi" } })];
      await prisma.user.update({ where: { id: "aisha" }, data: { someCustomers: true, worksFor: { create: { customerId: nord.id } } } });
      const agent = await withToken(["engagements"]);
      await expect(make(agent)).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("say who it is for") });
      for (const customer of ["VEST", "Vest Energi", vest.id]) await expect(make(agent, { customer }), customer).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("none is called") });
      await expect(make(agent, { customer: "own" })).rejects.toMatchObject({ statusCode: 400 });
      expect((await make(agent, { customer: "nord" })).code).toMatch(/^NORD-/);
    });

    it("makes none that is kept away from AI by its classification", async () => {
      await prisma.orgSettings.create({ data: { id: "org", aiBlockedLabels: ["confidential"] } });
      await expect(make(await withToken(["engagements"]))).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("kept away from AI") });
    });

    it("is somebody's own when the app writes in their name", async () => {
      const app = { ...(await withToken([])), rights: ["findings", "log", "imports", "engagements"], onlyIn: undefined, actsFor: { ...(await person("aisha")), app: "Burp", everywhere: true, engagementIds: [], direct: true, endsAt: null, aiBlockedLabels: [] } } as Agent;
      const made = await make(app);
      expect(made.audit).toMatchObject({ actor: { id: "aisha" } });
      expect(await prisma.engagement.findUnique({ where: { id: made.engagementId } })).toMatchObject({ createdById: "aisha" });
    });
  });

  describe("is made by somebody who", () => {
    const wants = (more: object = {}) => newTokenSchema.parse({ name: "CI", rights: ["findings"], everywhere: true, ...more });
    const check = async (who: string, b: ReturnType<typeof wants>, agentId: string | null = "recon", owner = "aisha") => checkToken(await person(who), b, agentId, await account(owner));

    it("plans engagements, when the token may make them", async () => {
      const b = wants({ rights: ["engagements"] });
      expect(await check("aisha", b)).toEqual([]);
      await expect(check("jonas", b)).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("You can't plan engagements yourself") });
      // Nor in the name of somebody who can't.
      await expect(check("aisha", b, null, "jonas")).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("Jonas") });
      await expect(checkToken(await person("aisha"), b, "recon", null)).rejects.toMatchObject({ statusCode: 409 });
    });

    it("reaches the customers that it would make them for", async () => {
      const [nord, vest] = [await prisma.customer.create({ data: { key: "NORD", name: "Nord Bank" } }), await prisma.customer.create({ data: { key: "VEST", name: "Vest Energi" } })];
      const limited = (id: string, customers: string[]) => prisma.user.create({ data: { id, email: `${id}@fjord.example`, name: id, roleId: "planner", someCustomers: true, worksFor: { create: customers.map((customerId) => ({ customerId })) } } });
      await limited("kari", [nord.id]);
      await limited("per", [nord.id]);
      await limited("lisa", [nord.id, vest.id]);
      const b = wants({ rights: ["engagements"], everywhere: false });
      for (const [who, owner] of [["kari", "kari"], ["kari", "per"], ["lisa", "kari"], ["aisha", "lisa"]] as const) expect(await check(who, b, null, owner), `${who} for ${owner}`).toEqual([]);
      for (const owner of ["aisha", "lisa"]) await expect(check("kari", b, null, owner), owner).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("reaches customers that you don't") });
    });

    it("sees all that it opens", async () => {
      await prisma.engagementMember.create({ data: { engagementId: shop, userId: "jonas", role: "tester" } });
      await expect(check("jonas", wants())).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("that you can't open") });
      expect(await check("jonas", wants({ everywhere: false, engagementIds: [shop] }))).toEqual([]);
      await expect(check("jonas", wants({ everywhere: false, engagementIds: [shop, bank] }))).rejects.toMatchObject({ statusCode: 409 });
    });

    it("may change the team, where the agent isn't on it yet", async () => {
      const lab = (await engagement("PT-26-003", { members: { create: [{ userId: "jonas", role: "lead" }] } })).id;
      const cloud = (await engagement("PT-26-004", { members: { create: [{ userId: "aisha", role: "lead" }, { userId: "jonas", role: "tester" }] } })).id;
      const b = (engagementIds: string[]) => wants({ everywhere: false, engagementIds });
      expect(await check("jonas", b([lab, lab]))).toEqual([lab]);
      await expect(check("jonas", b([cloud]))).rejects.toMatchObject({ statusCode: 409 });
      await expect(check("jonas", b(["made-up"]))).rejects.toMatchObject({ statusCode: 409 });
      for (const change of [{ status: "closed" }, { status: "active", lock: "locked" }]) {
        await prisma.engagement.update({ where: { id: lab }, data: change });
        await expect(check("jonas", b([lab])), JSON.stringify(change)).rejects.toMatchObject({ statusCode: 409 });
      }
    });

    it("says where it works, unless it makes its own", async () => {
      await expect(check("aisha", wants({ everywhere: false }))).rejects.toMatchObject({ statusCode: 400 });
      expect(await check("aisha", wants({ everywhere: false, rights: ["engagements"] }))).toEqual([]);
      for (const bad of [{ rights: ["everything"] }, { rights: undefined }, { everywhere: undefined }, { expiresInDays: 4000 }]) expect(newTokenSchema.safeParse({ name: "CI", rights: [], everywhere: true, ...bad }).success, JSON.stringify(bad)).toBe(false);
    });

    it("gets the secret once: only its hash is kept, and the agent joins the teams", async () => {
      const lab = (await engagement("PT-26-003", { members: { create: [{ userId: "aisha", role: "lead" }] } })).id;
      const b = wants({ everywhere: false, engagementIds: [shop, lab], expiresInDays: 30 });
      const actor = await person("aisha");
      const join = await check("aisha", b);
      const { row, secret } = await prisma.$transaction((tx) => issueToken(tx, actor, "recon", b, join));
      expect(JSON.stringify(row)).not.toContain(secret);
      expect(row).toMatchObject({ rights: ["findings"], everywhere: false, engagementIds: [shop, lab], createdById: "aisha" });
      expect(await prisma.engagementMember.findUnique({ where: { engagementId_userId: { engagementId: lab, userId: "recon" } } })).toMatchObject({ role: "agent" });
    });
  });
});
