import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { build } from "@flawtrail/core";
import type { PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// How many TODOs a finding has: who counts them, and who is told. Against a real
// PostgreSQL in a database of its own; skipped without DATABASE_URL. That typing
// counts them too is in servers.test.ts.

await testDatabase("_todos_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

vi.stubGlobal("createError", (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o));
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
const UTILS = join(import.meta.dirname, "../server/utils");
const utils: Record<string, unknown> = {};
for (const f of ["insights.ts", "customers.ts", ...(await readdir(UTILS))]) {
  if (!f.endsWith(".ts")) continue;
  for (const [name, value] of Object.entries(await import(/* @vite-ignore */ join(UTILS, f)))) vi.stubGlobal(name, (utils[name] = value));
}
const { agentListFindings, agentReadFinding } = utils as typeof import("../server/utils/agent");
const { cleanNarrative, createFinding } = utils as typeof import("../server/utils/findings");
const { ACCOUNT, accountOf } = utils as typeof import("../server/utils/auth");

interface Ev {
  who: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
}
/** What a route answers one person, or the status it refuses with. */
async function ask<T = never>(file: string, event: Ev): Promise<T> {
  const { default: handler } = (await import(/* @vite-ignore */ join(import.meta.dirname, `../server/api/${file}.ts`))) as { default: (e: Ev) => Promise<T> };
  return handler(event);
}

describe.skipIf(!hasDb)("the TODOs in a finding", () => {
  const { doc, p, code } = build;
  const E = "engagement";
  let prisma: PrismaClient;
  let db: typeof import("@flawtrail/db");
  let title = 0;

  const blank = { engagementId: E, userId: "tester", source: "manual", severity: "high", systemId: "portal", cvssVector: "", cvssScore: null, cwe: "", owasp: "", affected: [], references: [], tags: [], evidence: [] };
  /** As the app makes one, and where it is after that. */
  async function finding(narrative: Parameters<typeof cleanNarrative>[0], more: object = {}) {
    const f = await prisma.$transaction((tx) => createFinding(tx, { ...blank, title: `Finding ${++title}`, narrative: cleanNarrative(narrative) }));
    return prisma.finding.update({ where: { id: f.id }, data: more });
  }
  const counts = async () => (await prisma.finding.findMany({ orderBy: { number: "asc" }, select: { todos: true } })).map((f) => f.todos);
  const list = (who: string, query = {}) => ask<{ items: { title: string; todos: number | null }[] }>("engagements/[id]/findings/index.get", { who, params: { id: E }, query });

  beforeAll(async () => {
    db = await import("@flawtrail/db");
    prisma = db.getPrisma();
    const nitro = {
      prisma,
      collabRooms: { changed: () => undefined, flush: async () => undefined, presence: () => [] },
      getRouterParam: (e: Ev, name: string) => e.params?.[name],
      getQuery: (e: Ev) => e.query ?? {},
      readBody: async (e: Ev) => e.body,
      recordActivity: async () => undefined,
      resolveSessionUser: async (e: Ev) => accountOf(await prisma.user.findUniqueOrThrow({ where: { id: e.who }, select: ACCOUNT })),
    };
    for (const [name, value] of Object.entries(nitro)) vi.stubGlobal(name, value);
  });
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE "User", "Role", "Engagement", "Finding", "System", "OrgSettings" CASCADE`;
    await prisma.orgSettings.create({ data: { id: "org" } });
    const roles = { tests: ["findings.write"], owns: ["remediation.manage"], admin: ["settings.manage"], agent: ["agent.submit"] };
    await prisma.role.createMany({ data: Object.entries(roles).map(([id, permissions]) => ({ id, key: id, name: id, permissions })) });
    const people = { tester: "tests", colleague: "tests", owner: "owns", neighbour: "owns", admin: "admin" };
    await prisma.user.createMany({ data: Object.entries(people).map(([id, roleId]) => ({ id, email: `${id}@nordlys.invalid`, name: id, roleId })) });
    await prisma.user.create({ data: { id: "recon", email: "recon@agents.invalid", name: "Recon agent", kind: "agent", roleId: "agent", ownerId: "tester" } });
    for (const [id, userId] of [["portal", "owner"], ["intranet", "neighbour"]] as const) await prisma.system.create({ data: { id, key: id.toUpperCase(), name: id, owners: { create: { userId } } } });
    await prisma.engagement.create({ data: { id: E, code: "PT-26-001", title: "Shop", type: "web_app", status: "active", createdById: "tester", members: { create: [{ userId: "tester", role: "tester" }, { userId: "recon", role: "agent" }] }, systems: { create: [{ systemId: "portal" }, { systemId: "intranet" }] } } });
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllGlobals();
  });

  const two = { description: doc(p("Runs [TODO: which version] of it."), code("bash", "# TODO: theirs")), impact: doc(p("TBD")) };

  it("are counted when it is made", async () => {
    await finding(two);
    await finding({ description: doc(p("Done.")) });
    expect(await counts()).toEqual([2, 0]);
  });

  it("are counted later where nobody did, and nobody changed the finding by that", async () => {
    const before = await finding(two, { todos: null });
    await finding({}, { todos: null });
    expect(await db.countTodos(prisma)).toBe(2);
    expect(await counts()).toEqual([2, 0]);
    expect((await prisma.finding.findUniqueOrThrow({ where: { id: before.id } })).updatedAt).toEqual(before.updatedAt);
    expect(await db.countTodos(prisma)).toBe(0);
  });

  it("are counted again when the organisation chooses other words", async () => {
    await finding(two);
    await finding({ steps: doc(p("PENDING: the request")) });
    const words = (todoWords: string) => ask<{ todoWords: string }>("settings/index.patch", { who: "admin", body: { todoWords } });
    expect((await words(" PENDING,TBD ,, TBD")).todoWords).toBe("PENDING, TBD");
    expect(await counts()).toEqual([1, 1]);
    await words("");
    expect(await counts()).toEqual([0, 0]);
    await words("TODO");
    expect(await counts()).toEqual([1, 0]);
  });

  it("are told to the team, and never to the owner of the system", async () => {
    await prisma.engagement.update({ where: { id: E }, data: { status: "delivered" } });
    const released = await finding(two, { title: "Released", state: "ready", releasedAt: new Date(), status: "open" });
    await finding(two, { title: "Not released" });
    await finding(two, { title: "Of another system", systemId: "intranet", state: "ready", releasedAt: new Date(), status: "open" });

    expect((await list("tester")).items.map((f) => [f.title, f.todos])).toEqual([["Released", 2], ["Not released", 2], ["Of another system", 2]]);
    // The owner has the text of the first and may read it; that it is unfinished stays with the team.
    const theirs = await list("owner");
    expect(theirs.items.map((f) => [f.title, f.todos])).toEqual([["Released", null]]);
    expect((await list("owner", { todos: "1" })).items).toEqual(theirs.items);
    const one = await ask<Record<string, unknown>>("findings/[id]/index.get", { who: "owner", params: { id: released.id } });
    expect(one).toMatchObject({ title: "Released", access: { view: "released" } });
    expect(Object.keys(one)).not.toContain("todos");
    await expect(list("colleague")).rejects.toMatchObject({ statusCode: 404 });

    // Without the words, nothing in their browser highlights or counts them either.
    const words = async (who: string) => (await ask<{ todoWords: string[] }>("workspace.get", { who })).todoWords;
    expect(await words("tester")).toEqual(["TODO", "TBD", "FIXME"]);
    expect(await words("owner")).toEqual([]);
  });

  it("are highlighted in a draft of the report, and not in what was delivered", async () => {
    await prisma.reportVersion.create({ data: { engagementId: E, number: 1, content: doc(p("TODO")) as object, data: { findings: [] }, meta: {}, components: [] } });
    const print = (query: Record<string, string>) => ask<{ todoWords?: string[] }>("print/[id].get", { who: "tester", params: { id: E }, query });
    expect((await print({ drafts: "1" })).todoWords).toEqual(["TODO", "TBD", "FIXME"]);
    expect(await print({ v: "1" })).not.toHaveProperty("todoWords");
  });

  it("are told to agents: how many in the list, and which in one", async () => {
    const f = await finding(two);
    const agent = { ...accountOf(await prisma.user.findUniqueOrThrow({ where: { id: "recon" }, select: ACCOUNT })), rights: ["findings"] } as unknown as Parameters<typeof agentReadFinding>[0];
    expect((await agentListFindings(agent, E)).map((x) => x.todos)).toEqual([2]);
    expect((await agentReadFinding(agent, f.id)).todos).toEqual([{ section: "description", text: "[TODO: which version]" }, { section: "impact", text: "TBD" }]);
  });
});
