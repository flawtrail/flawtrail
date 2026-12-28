import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenRight } from "@flawtrail/core";
import type { PrismaClient } from "@flawtrail/db";
import type { H3Event } from "h3";
import { testDatabase } from "../../worker/test/database";

// API keys that people make for themselves, tried the way somebody would who found
// one, or who wants a key of theirs to do more than they may. Against a real
// PostgreSQL in a database of its own; skipped without DATABASE_URL.

await testDatabase("_own_keys_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubEnv("NUXT_PUBLIC_ORIGIN", "");
vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { addComment, agentCreateEngagement, agentImport, agentReadFinding, engagementBrief, listEngagementsFor, listReportsOf, reportToInbox, submitFinding } = utils as typeof import("../server/utils/agent");
const { agentCommentSchema, agentFindingSchema, agentImportSchema, agentLogSchema, agentNewEngagementSchema, agentReportSchema } = utils as typeof import("../server/utils/agent-tools");
const { agentLogActivity } = utils as typeof import("../server/utils/activity-log");
const { ACCOUNT, accountOf, requireApiKey, requireApiToken, requireUser } = utils as typeof import("../server/utils/auth");
const { issueToken } = utils as typeof import("../server/utils/agent-tokens");
const { callerAgain, endConnectionsOf } = utils as typeof import("../server/utils/connections");
const { checkOwnKey, listOwnKeys, newOwnKeySchema, ownRights, revokeKey } = utils as typeof import("../server/utils/own-keys");
const access = await import("@flawtrail/db").then((m) => m.access);

// What the server gives every request, as far as a key needs it.
vi.stubGlobal("getHeader", (e: { headers: Record<string, string> }, name: string) => e.headers[name]);
vi.stubGlobal("throttle", async () => {});
vi.stubGlobal("keptIp", () => "203.0.113.7");
// Nobody signed in: only the key came along.
vi.stubGlobal("getUserSession", async () => ({}));
vi.stubGlobal("recordActivity", async (_e: unknown, r: object) => void recorded.push(r));
const recorded: object[] = [];
const event = (secret?: string) => ({ headers: secret ? { authorization: `Bearer ${secret}` } : {}, context: {} }) as unknown as H3Event;

const ALL: TokenRight[] = ["findings", "report", "log", "imports", "engagements"];

describe.skipIf(!hasDb)("an API key of a person", () => {
  let prisma: PrismaClient;
  let shop: string;
  let bank: string;

  const person = async (id: string) => accountOf(await prisma.user.findUniqueOrThrow({ where: { id }, select: ACCOUNT }));
  const wants = (more: object = {}) => newOwnKeySchema.parse({ name: "Import", rights: ["findings"], all: true, ...more });
  /** Makes one, as the endpoint does. */
  const make = async (who: string, more: object = {}) => {
    const [me, b] = [await person(who), wants(more)];
    await checkOwnKey(me, b);
    const { row, secret } = await prisma.$transaction((tx) => issueToken(tx, me, me.id, b));
    return { id: row.id, secret, row, call: (need: "read" | TokenRight = "read") => requireApiToken(event(secret), need) };
  };
  const opens = async (key: { call: () => Promise<Awaited<ReturnType<typeof requireApiToken>>> }) => (await listEngagementsFor(await key.call(), true)).map((e) => e.code).sort();
  const refused = (statusCode: number, part = "") => ({ statusCode, message: expect.stringContaining(part) });
  const everybody = (connectApps: boolean) => prisma.orgSettings.upsert({ where: { id: "org" }, create: { id: "org", connectApps }, update: { connectApps } });

  beforeAll(async () => {
    prisma = (await import("@flawtrail/db")).getPrisma();
    vi.stubGlobal("prisma", prisma);
  });
  beforeEach(async () => {
    recorded.length = 0;
    await prisma.$executeRaw`TRUNCATE "User", "Role", "Engagement", "Finding", "Customer", "OrgSettings", "Counter", "InboxItem", "ActivityEvent" CASCADE`;
    const role = (id: string, permissions: string[]) => prisma.role.create({ data: { id, key: id, name: id, permissions } });
    await role("lead", ["findings.write", "findings.review", "engagements.manage", "engagements.view_all", "imports.run", "agents.manage", "users.manage", "settings.manage"]);
    await role("tester", ["findings.write"]);
    await role("viewer", ["engagements.view_all"]);
    const user = (id: string, roleId: string) => prisma.user.create({ data: { id, email: `${id}@fjord.example`, name: id[0]!.toUpperCase() + id.slice(1), roleId } });
    for (const [id, roleId] of [["aisha", "lead"], ["jonas", "tester"], ["vera", "viewer"]] as const) await user(id, roleId);
    await everybody(true);
    const engagement = (code: string, members: { userId: string; role: string }[], more: object = {}) => prisma.engagement.create({ data: { code, title: `Test ${code}`, type: "web_app", status: "active", label: "internal", createdById: "aisha", members: { create: members }, ...more } });
    shop = (await engagement("PT-26-001", [{ userId: "aisha", role: "lead" }, { userId: "jonas", role: "tester" }])).id;
    bank = (await engagement("PT-26-002", [{ userId: "aisha", role: "lead" }])).id;
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe("who can have one", () => {
    it("is whoever writes findings, when the organisation lets everybody, and otherwise only who manages agents", async () => {
      const key = await make("jonas");
      await everybody(false);
      await expect(make("jonas")).rejects.toMatchObject(refused(403, "You can't create API keys"));
      // The one there was stops at once, and works again when it is turned back on.
      await expect(key.call()).rejects.toMatchObject(refused(401, "doesn't work now"));
      expect(await callerAgain(key.id)).toBeNull();
      await expect((await make("aisha")).call()).resolves.toMatchObject({ id: "aisha" });
      await everybody(true);
      await expect(key.call()).resolves.toMatchObject({ id: "jonas" });
    });

    it("isn't somebody who only reads, or somebody at a customer", async () => {
      await expect(make("vera")).rejects.toMatchObject(refused(403));
      const nord = await prisma.customer.create({ data: { key: "NORD", name: "Nord Bank" } });
      const key = await make("jonas");
      await prisma.user.update({ where: { id: "jonas" }, data: { customerId: nord.id } });
      await expect(key.call()).rejects.toMatchObject(refused(401));
      await expect(make("jonas")).rejects.toMatchObject(refused(403));
    });
  });

  describe("does no more than its person", () => {
    it("can't be made with a permission they don't have", async () => {
      expect([ownRights(await person("jonas")), ownRights(await person("aisha"))]).toEqual([["findings", "report", "log"], ALL]);
      for (const right of ["imports", "engagements"] as const) await expect(make("jonas", { rights: [right] }), right).rejects.toMatchObject(refused(403, "can't do more than you can"));
      // Nor for an engagement they can't write in, one they only watch, or one that isn't there.
      await expect(make("jonas", { rights: ["findings"], all: false, engagementIds: [shop, bank] })).rejects.toMatchObject(refused(409));
      await prisma.engagementMember.create({ data: { engagementId: bank, userId: "jonas", role: "observer" } });
      for (const id of [bank, "made-up"]) await expect(make("jonas", { rights: ["findings"], all: false, engagementIds: [id] })).rejects.toMatchObject(refused(409));
      await expect(make("jonas", { rights: ["findings"], all: false })).rejects.toMatchObject(refused(400));
      expect(await prisma.apiToken.count()).toBe(0);
    });

    it("loses what their role loses, at the next request", async () => {
      const key = await make("aisha", { rights: ALL });
      const scan = agentImportSchema.parse({ fileName: "scan.jsonl", content: '{"template-id":"x","info":{"name":"X","severity":"low"},"host":"https://shop.example","matched-at":"https://shop.example"}' });
      const portal = agentNewEngagementSchema.parse({ title: "Customer portal", type: "web_app" });
      await agentImport(await key.call("imports"), shop, scan);
      const role = (permissions: string[]) => prisma.role.update({ where: { id: "lead" }, data: { permissions } });
      await role(["findings.write", "engagements.view_all", "agents.manage"]);
      await expect(agentImport(await key.call(), shop, scan)).rejects.toMatchObject({ statusCode: 403 });
      await expect(key.call("engagements").then((c) => agentCreateEngagement(c, portal))).rejects.toMatchObject({ statusCode: 403 });
      expect(await prisma.engagement.count()).toBe(2);
      // Without writing findings there is no name to write them in, so nothing is left of it, reading included.
      await role(["engagements.view_all", "agents.manage"]);
      await expect(key.call()).rejects.toMatchObject(refused(401, "doesn't work now"));
    });

    it("dies with their account, and ends for good when they are signed out everywhere", async () => {
      const [key, over] = [await make("jonas", { rights: ["findings"] }), await make("jonas", { rights: [], expiresInDays: 1 })];
      await prisma.user.update({ where: { id: "jonas" }, data: { isActive: false } });
      await expect(key.call()).rejects.toMatchObject(refused(401));
      await prisma.user.update({ where: { id: "jonas" }, data: { isActive: true } });
      await prisma.apiToken.update({ where: { id: over.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await expect(over.call()).rejects.toMatchObject(refused(401, "unknown, revoked or expired"));
      const other = await make("aisha");
      expect(await endConnectionsOf("jonas", "person")).toEqual({ apps: 0, keys: 1 });
      await expect(key.call()).rejects.toMatchObject(refused(401, "unknown, revoked or expired"));
      await expect(other.call()).resolves.toMatchObject({ id: "aisha" });
      await prisma.user.delete({ where: { id: "jonas" } }).catch(() => {});
      expect(await prisma.apiToken.count({ where: { userId: "jonas", revokedAt: null } })).toBe(0);
    });

    it("has none of what they may do in the app", async () => {
      const caller = await (await make("aisha", { rights: ALL })).call();
      expect(caller).toMatchObject({ kind: "agent", permissions: ["agent.submit", "imports.run"], actsFor: { via: "own", direct: true } });
      // They lead both and manage everything. The key plans, reviews and delivers nothing.
      expect(await prisma.engagement.count({ where: access.planScope(caller) })).toBe(0);
      const e = await prisma.engagement.findUniqueOrThrow({ where: { id: shop } });
      expect(await access.engagementAccessFor(prisma, caller, e)).toMatchObject({ role: "agent", canManage: false });
      expect(await access.engagementAccessFor(prisma, await person("aisha"), e)).toMatchObject({ role: "lead", canManage: true });
    });
  });

  describe("reaches no more than was chosen", () => {
    it("all engagements is all they can write in, as that is now", async () => {
      const key = await make("jonas", { rights: ["findings"] });
      expect(await opens(key)).toEqual(["PT-26-001"]);
      await prisma.engagementMember.create({ data: { engagementId: bank, userId: "jonas", role: "tester" } });
      expect(await opens(key)).toEqual(["PT-26-001", "PT-26-002"]);
      await prisma.engagementMember.deleteMany({ where: { userId: "jonas" } });
      expect(await opens(key)).toEqual([]);
      await expect(engagementBrief(await key.call(), shop)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("selected ones stay the only ones, and only while they can write there", async () => {
      const key = await make("aisha", { all: false, engagementIds: [shop] });
      expect(await opens(key)).toEqual(["PT-26-001"]);
      const f = await prisma.finding.create({ data: { engagementId: bank, title: "Orders of others", severity: "high", state: "draft", createdById: "aisha" } });
      const caller = await key.call();
      // Their own finding, in an engagement that wasn't chosen.
      for (const act of [() => agentReadFinding(caller, f.id), () => addComment(caller, f.id, agentCommentSchema.parse({ text: "Hi" })), () => submitFinding(caller, bank, agentFindingSchema.parse({ title: "X" }))]) await expect(act()).rejects.toMatchObject({ statusCode: 404 });
      await prisma.engagement.update({ where: { id: shop }, data: { lock: "locked" } });
      await expect(submitFinding(await key.call(), shop, agentFindingSchema.parse({ title: "X" }))).rejects.toMatchObject({ statusCode: expect.any(Number) });
    });

    it("doesn't open released findings of a system they own, when that engagement isn't theirs to write in", async () => {
      const system = await prisma.system.create({ data: { key: "PORTAL", name: "Portal", owners: { create: { userId: "jonas" } } } });
      const f = await prisma.finding.create({ data: { engagementId: bank, title: "Orders of others", severity: "high", state: "open", number: 1, releasedAt: new Date(), systemId: system.id, createdById: "aisha" } });
      expect(await access.findingAccessFor(prisma, await person("jonas"), f)).not.toBeNull();
      const caller = await (await make("jonas", { rights: ["findings"] })).call();
      expect(await access.findingAccessFor(prisma, caller, f)).toBeNull();
      await expect(agentReadFinding(caller, f.id)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("leaves out what is kept away from AI, unless they picked it", async () => {
      await prisma.engagement.update({ where: { id: bank }, data: { aiExcluded: true } });
      const [all, picked] = [await make("aisha"), await make("aisha", { all: false, engagementIds: [bank] })];
      expect([await opens(all), await opens(picked)]).toEqual([["PT-26-001"], ["PT-26-002"]]);
    });

    it("stays outside the walls between customers", async () => {
      const [nord, vest] = [await prisma.customer.create({ data: { key: "NORD", name: "Nord Bank" } }), await prisma.customer.create({ data: { key: "VEST", name: "Vest Energi" } })];
      await prisma.engagement.update({ where: { id: bank }, data: { customerId: nord.id } });
      await prisma.engagement.update({ where: { id: shop }, data: { customerId: vest.id } });
      const [all, picked] = [await make("aisha"), await make("aisha", { all: false, engagementIds: [bank] })];
      await prisma.user.update({ where: { id: "aisha" }, data: { someCustomers: true, worksFor: { create: { customerId: vest.id } } } });
      expect([await opens(all), await opens(picked)]).toEqual([["PT-26-001"], []]);
    });

    it("opens what it made itself, and no other key does", async () => {
      const [key, other] = [await make("aisha", { rights: ALL, all: false, engagementIds: [shop] }), await make("aisha", { rights: ALL, all: false, engagementIds: [shop] })];
      const made = await agentCreateEngagement(await key.call(), agentNewEngagementSchema.parse({ title: "Customer portal", type: "web_app" }));
      expect(await prisma.engagement.findUnique({ where: { id: made.engagementId }, include: { members: true } })).toMatchObject({ createdById: "aisha", members: [{ userId: "aisha", role: "lead" }] });
      expect([await opens(key), await opens(other)]).toEqual([["PT-26-001", made.code].sort(), ["PT-26-001"]]);
    });
  });

  describe("opens nothing but /api/v1", () => {
    it("is no session: whatever a page asks for doesn't know it, so a key makes no keys", async () => {
      const { secret } = await make("aisha", { rights: ALL });
      await expect(requireUser(event(secret))).rejects.toMatchObject({ statusCode: 401 });
    });

    it("doesn't work over MCP, where an AI writes", async () => {
      const { secret } = await make("aisha");
      await expect(requireApiKey(event(secret), secret, "mcp")).rejects.toMatchObject(refused(403, "only works with the REST API"));
      await expect(requireApiKey(event(secret), secret, "v1")).resolves.toMatchObject({ id: "aisha" });
    });
  });

  it("writes in their name: a draft of theirs, without triage, and only what it was allowed", async () => {
    const key = await make("jonas", { rights: ["findings"] });
    const { findingId } = await submitFinding(await key.call("findings"), shop, agentFindingSchema.parse({ title: "Open redirect" }));
    expect(await prisma.finding.findUnique({ where: { id: findingId } })).toMatchObject({ createdById: "jonas", state: "draft" });
    await expect(agentLogActivity(await key.call(), shop, agentLogSchema.parse({ entries: [{ startedAt: "2026-12-04T13:05:10Z", tool: "nmap" }] }))).rejects.toMatchObject({ statusCode: 403 });
    const reads = await make("jonas", { rights: [] });
    await expect(submitFinding(await reads.call(), shop, agentFindingSchema.parse({ title: "X" }))).rejects.toMatchObject(refused(403, "is read-only"));
    await expect(reads.call("findings")).rejects.toMatchObject({ statusCode: 403 });
    // The engagement still has the team it had.
    expect(await prisma.engagementMember.count({ where: { engagementId: shop } })).toBe(2);
  });

  it("lists only the reports that came in with it", async () => {
    const [one, two] = [await make("jonas", { rights: ["findings"] }), await make("jonas", { rights: ["findings"] })];
    const caller = await one.call();
    const { audit, reportId } = await reportToInbox(caller, agentReportSchema.parse({ title: "Open Redis" }));
    await prisma.activityEvent.create({ data: { actorId: "jonas", action: audit!.action, entityType: "inbox", entityId: reportId, tokenId: one.id } });
    expect((await listReportsOf(caller)).map((r) => r.id)).toEqual([reportId]);
    expect(await listReportsOf(await two.call())).toEqual([]);
  });

  describe("is kept and shown", () => {
    it("without its secret, and says what it reaches as far as the reader may know", async () => {
      const { secret, row } = await make("aisha", { all: false, engagementIds: [shop, bank], expiresInDays: 30 });
      expect(JSON.stringify([row, await prisma.apiToken.findMany()])).not.toContain(secret);
      const list = async (who: string) => listOwnKeys({}, await person(who));
      expect(JSON.stringify(await list("aisha"))).not.toMatch(new RegExp(`${secret}|${row.tokenHash}`));
      expect(await list("aisha")).toMatchObject([{ person: { name: "Aisha" }, reach: "some", works: true, beyond: 0, engagements: [{ code: "PT-26-001" }, { code: "PT-26-002" }] }]);
      expect(await list("jonas")).toMatchObject([{ beyond: 1, engagements: [{ code: "PT-26-001" }] }]);
      await prisma.user.update({ where: { id: "aisha" }, data: { isActive: false } });
      expect(await list("jonas")).toMatchObject([{ works: false, engagements: [], beyond: 0 }]);
    });

    it("until it is revoked: by its person, or by whoever manages agents, and by nobody else", async () => {
      const key = await make("aisha");
      await expect(revokeKey(event(), await person("jonas"), { id: key.id, userId: "jonas" })).rejects.toMatchObject({ statusCode: 404 });
      await expect(key.call()).resolves.toMatchObject({ id: "aisha" });
      await revokeKey(event(), await person("aisha"), { id: key.id, userId: "aisha" });
      await expect(key.call()).rejects.toMatchObject(refused(401, "unknown, revoked or expired"));
      expect(await callerAgain(key.id)).toBeNull();
      const theirs = await make("jonas", { rights: [] });
      for (let i = 0; i < 2; i++) await revokeKey(event(), await person("aisha"), { id: theirs.id });
      expect(recorded).toMatchObject([{ action: "revoked_token", entityId: key.id }, { action: "revoked_token", entityId: theirs.id, metadata: { person: "Jonas" } }]);
    });
  });
});
