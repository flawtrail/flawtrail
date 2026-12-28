import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test as base, expect, type APIRequestContext } from "@playwright/test";
import { tokenFor } from "./agent-helpers";
import { storageFor } from "./env";
import { engagementIds } from "./helpers";

// What the server refuses, leaves out or does in one go, whatever the page
// that asks. Each test makes what it changes and takes it away again.
type Who = Parameters<typeof storageFor>[0];
interface Fixtures {
  as: (who: Who | { bearer: string } | null) => Promise<APIRequestContext>;
  /** Run after the test, last one first. */
  later: (fn: () => Promise<unknown>) => void;
}
const test = base.extend<Fixtures>({
  as: async ({ playwright, baseURL }, use) => {
    const made: APIRequestContext[] = [];
    await use(async (who) => {
      const signedIn = typeof who === "string";
      const ctx = await playwright.request.newContext({
        baseURL,
        storageState: signedIn ? storageFor(who) : { cookies: [], origins: [] },
        extraHTTPHeaders: who && !signedIn ? { authorization: `Bearer ${who.bearer}` } : { origin: baseURL! },
      });
      made.push(ctx);
      return ctx;
    });
    for (const c of made) await c.dispose();
  },
  // Asks for `as`, so that the sessions are still there.
  later: async ({ as: _ }, use) => {
    const list: (() => Promise<unknown>)[] = [];
    await use((fn) => void list.unshift(fn));
    for (const fn of list) await fn();
  },
});
test.skip(({ isMobile }) => isMobile, "API checks don't depend on the screen");

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
async function ok<T = Record<string, never>>(p: Promise<Awaited<ReturnType<APIRequestContext["get"]>>>): Promise<T> {
  const r = await p;
  expect(r.ok(), `${r.url()} ${r.status()} ${r.ok() ? "" : await r.text()}`).toBe(true);
  return (await r.json()) as T;
}
interface Workspace {
  systems: { id: string; key: string }[];
  people: { id: string; name: string }[];
}
interface Finding {
  id: string;
  number: number;
  state: string;
  severity: string;
  dueAt: string | null;
  releasedAt: string | null;
  systemId?: string | null;
  affected: string[];
  evidence: unknown[];
}

/** An engagement of its own, with the admin as lead. */
async function engagement(admin: APIRequestContext, later: Fixtures["later"], systemKeys: string[] = [], delivered = false) {
  const ws = await ok<Workspace>(admin.get("/api/workspace"));
  const systemIds = systemKeys.map((k) => ws.systems.find((s) => s.key === k)!.id);
  const e = await ok<{ id: string; code: string }>(admin.post("/api/engagements", { data: { title: `Guards (e2e ${Date.now()})`, type: "web_app", systemIds } }));
  // What was delivered can only be closed.
  later(async () => ok(delivered ? admin.post(`/api/engagements/${e.id}/status`, { data: { status: "closed" } }) : admin.delete(`/api/engagements/${e.id}`)));
  await ok(admin.post(`/api/engagements/${e.id}/status`, { data: { status: "active" } }));
  return { ...e, ws, systemIds };
}
const newFinding = (api: APIRequestContext, engagementId: string, data: Record<string, unknown>) => ok<{ id: string }>(api.post(`/api/engagements/${engagementId}/findings`, { data: { description: doc("x"), ...data } }));
const move = (api: APIRequestContext, id: string, to: string) => api.post(`/api/findings/${id}/transition`, { data: { to } });

test("whoever may manage people can't make anyone more than themselves", async ({ as, later }) => {
  const admin = await as("admin");
  const stamp = Date.now();
  const { roles } = await ok<{ roles: { id: string; key: string; permissions: string[] }[] }>(admin.get("/api/roles"));
  const byKey = (k: string) => roles.find((r) => r.key === k)!.id;

  // The role of the agents can be changed, but never gets more than agents may do.
  const agentRole = roles.find((r) => r.key === "agent")!;
  later(async () => ok(admin.patch(`/api/roles/${agentRole.id}`, { data: { permissions: agentRole.permissions } })));
  await ok(admin.patch(`/api/roles/${agentRole.id}`, { data: { permissions: ["agent.submit", "users.manage"] } }));
  const after = await ok<{ roles: { id: string; permissions: string[] }[] }>(admin.get("/api/roles"));
  expect(after.roles.find((r) => r.id === agentRole.id)!.permissions).toEqual(["agent.submit"]);

  const clerkRole = await ok<{ id: string }>(admin.post("/api/roles", { data: { name: `Clerk ${stamp}`, permissions: ["users.manage", "comments.write"] } }));
  later(async () => ok(admin.delete(`/api/roles/${clerkRole.id}`)));
  const login = { email: `clerk-${stamp}@nordlys.example`, password: `clerk-${stamp}-password` };
  const clerkUser = await ok<{ id: string }>(admin.post("/api/users", { data: { ...login, name: "A Clerk", roleId: clerkRole.id } }));
  // People aren't deleted: they are turned off, with a role that stays.
  later(async () => ok(admin.patch(`/api/users/${clerkUser.id}`, { data: { isActive: false, roleId: byKey("viewer") } })));

  const clerk = await as(null);
  await ok(clerk.post("/api/auth/login", { data: login }));
  const status = async (p: ReturnType<APIRequestContext["post"]>) => (await p).status();

  // Not their own role, not a new one, and not by way of somebody else.
  expect(await status(clerk.patch(`/api/users/${clerkUser.id}`, { data: { roleId: byKey("admin") } }))).toBe(403);
  expect(await status(clerk.patch(`/api/roles/${clerkRole.id}`, { data: { permissions: ["users.manage", "settings.manage"] } }))).toBe(403);
  expect(await status(clerk.patch(`/api/roles/${byKey("admin")}`, { data: { name: "Mine" } }))).toBe(403);
  expect(await status(clerk.post("/api/roles", { data: { name: "All", permissions: ["users.manage", "engagements.view_all"] } }))).toBe(403);
  expect(await status(clerk.post("/api/users", { data: { email: `x-${stamp}@nordlys.example`, name: "X", roleId: byKey("security_lead") } }))).toBe(403);
  const { users } = await ok<{ users: { id: string; email: string }[] }>(admin.get("/api/users"));
  const boss = users.find((p) => p.email === "jonas.berg@nordlys.example")!;
  expect(await status(clerk.patch(`/api/users/${boss.id}`, { data: { password: "a-new-password-for-them" } }))).toBe(403);
  for (const what of ["passkeys", "second-step", "sessions"]) expect(await status(clerk.delete(`/api/users/${boss.id}/${what}`)), what).toBe(403);

  // What they do have, they may give.
  const small = await ok<{ id: string }>(clerk.post("/api/roles", { data: { name: `Commenter ${stamp}`, permissions: ["comments.write"] } }));

  // Somebody who may do no more, but works on something they can't open: whoever signs in as them could.
  const other = await ok<{ id: string }>(clerk.post("/api/users", { data: { email: `other-${stamp}@nordlys.example`, name: "Another", roleId: small.id } }));
  later(async () => {
    await ok(admin.patch(`/api/users/${other.id}`, { data: { isActive: false, roleId: byKey("viewer") } }));
    await ok(admin.delete(`/api/roles/${small.id}`));
  });
  const takeOver = async () => [
    await status(clerk.patch(`/api/users/${other.id}`, { data: { password: "a-new-password-for-them" } })),
    ...(await Promise.all(["passkeys", "second-step", "sessions"].map((what) => status(clerk.delete(`/api/users/${other.id}/${what}`))))),
  ];
  // They have no passkeys and no second step to remove yet, and only that is what stops it.
  expect(await takeOver()).toEqual([200, 409, 409, 200]);
  const { id, ws, systemIds } = await engagement(admin, later, ["PORTAL"]);
  const me = ws.people.find((p) => p.name === "Jonas Berg")!.id;
  const team = (...more: object[]) => ok(admin.put(`/api/engagements/${id}/team`, { data: { members: [{ userId: me, role: "lead" }, ...more] } }));
  await team({ userId: other.id, role: "observer" });
  expect(await takeOver()).toEqual([403, 403, 403, 403]);
  await team();
  type Owner = { kind: string; id: string; role: string };
  const { owners } = await ok<{ owners: Owner[] }>(admin.get(`/api/systems/${systemIds[0]}`));
  const own = (list: Owner[]) => ok(admin.put(`/api/systems/${systemIds[0]}/owners`, { data: { owners: list.map(({ kind, id, role }) => ({ kind, id, role })) } }));
  later(() => own(owners));
  await own([...owners, { kind: "person", id: other.id, role: "technical" }]);
  expect(await takeOver()).toEqual([403, 403, 403, 403]);
  await own(owners);
  // Nor by way of a group: one that works on something they can't open isn't theirs to change.
  const group = await ok<{ id: string }>(clerk.post("/api/groups", { data: { name: `Theirs ${stamp}`, memberIds: [other.id] } }));
  later(() => ok(admin.delete(`/api/groups/${group.id}`)));
  await ok(clerk.patch(`/api/groups/${group.id}`, { data: { description: "Changed" } }));
  await own([...owners, { kind: "group", id: group.id, role: "technical" }]);
  expect(await takeOver()).toEqual([403, 403, 403, 403]);
  expect(await status(clerk.patch(`/api/groups/${group.id}`, { data: { memberIds: [] } }))).toBe(403);
  expect(await status(clerk.delete(`/api/groups/${group.id}`))).toBe(403);
});

test("nobody sends more than a sign-in before the server knows who they are", async ({ as }) => {
  test.setTimeout(120_000);
  const root = join(import.meta.dirname, "../server/api");
  // These are for people who aren't signed in, and take little (middleware/02.body-size.ts).
  const open = /^\/api\/(auth|oauth|demo|shared|plugins\/hooks)\//;
  const routes = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .flatMap((f) => {
      const [, path, method] = /^(.+?)(?:\/index)?\.(post|put|patch|delete)\.ts$/.exec(relative(root, join(f.parentPath, f.name)).replaceAll("\\", "/")) ?? [];
      return path ? [{ method: method!, url: `/api/${path.replace(/\[\w+\]/g, "1")}` }] : [];
    })
    .filter((r) => !open.test(r.url));
  expect(routes.length).toBeGreaterThan(120);
  const nobody = await as(null);
  // Not JSON: whoever answers that it is wrong has read it.
  const ask = async (r: (typeof routes)[number]) => ({ ...r, status: (await nobody.fetch(r.url, { method: r.method, headers: { "content-type": "application/json" }, data: Buffer.from('{"a":') })).status() });
  // A few at a time: the development server makes a page of its own for each refusal,
  // and on a slow computer the last of them all at once would wait too long.
  const answers = [];
  for (let i = 0; i < routes.length; i += 8) answers.push(...(await Promise.all(routes.slice(i, i + 8).map(ask))));
  expect(answers).toHaveLength(routes.length);
  expect(answers.filter((a) => a.status !== 401 && a.status !== 404)).toEqual([]);
});

test("whoever manages agents gets no API key that opens more than they can", async ({ as, later }) => {
  const admin = await as("admin");
  const stamp = Date.now();
  const { roles } = await ok<{ roles: { id: string; key: string }[] }>(admin.get("/api/roles"));
  const role = await ok<{ id: string }>(admin.post("/api/roles", { data: { name: `Keeper ${stamp}`, permissions: ["agents.manage"] } }));
  later(async () => ok(admin.delete(`/api/roles/${role.id}`)));
  const login = { email: `keeper-${stamp}@nordlys.example`, password: `keeper-${stamp}-password` };
  const user = await ok<{ id: string }>(admin.post("/api/users", { data: { ...login, name: "A Keeper", roleId: role.id } }));
  later(async () => ok(admin.patch(`/api/users/${user.id}`, { data: { isActive: false, roleId: roles.find((r) => r.key === "viewer")!.id } })));
  const keeper = await as(null);
  await ok(keeper.post("/api/auth/login", { data: login }));

  const agents = await ok<{ id: string; name: string; engagements: unknown[]; beyond: number }[]>(keeper.get("/api/agents"));
  const recon = agents.find((a) => a.name === "Recon agent")!;
  expect(recon).toMatchObject({ engagements: [] });
  expect(recon.beyond).toBeGreaterThan(0);
  const r = await keeper.post(`/api/agents/${recon.id}/tokens`, { data: tokenFor("mine", "all", "read") });
  expect(r.status(), await r.text()).toBe(403);
  // Nor by naming one of them.
  const beyond = (await engagementIds(admin))["PT-26-016"]!;
  const named = await keeper.post(`/api/agents/${recon.id}/tokens`, { data: tokenFor("mine", [beyond], "read") });
  expect(named.status(), await named.text()).toBe(409);
});

test("a system owner learns nothing about the other systems of an engagement", async ({ as, later }) => {
  const admin = await as("admin");
  const owner = await as("owner");
  const { id, code, ws, systemIds: [mine, other] } = await engagement(admin, later, ["PORTAL", "SCADA"], true);
  const put = async (title: string, systemId: string | null) => {
    const { id: finding } = await newFinding(admin, id, { title, severity: "low", systemId });
    for (const to of ["in_review", "ready"]) await ok(move(admin, finding, to));
    return finding;
  };
  const shown = await put("On the portal", mine!);
  const hidden = [await put("On the control system", other!), await put("On nothing in particular", null)];
  await ok(admin.post(`/api/engagements/${id}/deliver`, { data: {} }));

  const { items } = await ok<{ items: { id: string; systems: { id: string }[] }[] }>(owner.get("/api/engagements?status=all"));
  expect(items.find((e) => e.id === id)?.systems.map((s) => s.id), code).toEqual([mine]);
  const list = async (q: string) => (await ok<{ items: { id: string }[] }>(owner.get(`/api/engagements/${id}/findings${q}`))).items.map((f) => f.id);
  expect(await list("")).toEqual([shown]);
  // Not even how many there are, by asking for another system.
  for (const q of ["none", other]) expect(await list(`?system=${q}`), String(q)).toEqual([]);
  const said = await (await owner.get(`/api/engagements/${id}`)).text();
  for (const word of [...hidden, "On the control system", "SCADA", ws.systems.find((s) => s.key === "SCADA")!.id]) expect(said).not.toContain(word);

  // What moves to somebody else's system goes out of the owner's history too.
  await ok(admin.post(`/api/findings/${shown}/threads`, { data: { body: "For the owner", visibility: "shared" } }));
  const history = async () => Promise.all(["/api/home", `/api/engagements/${id}/activity`].map(async (url) => (await owner.get(url)).text()));
  for (const text of await history()) expect(text).toContain("On the portal");
  await ok(admin.post(`/api/engagements/${id}/status`, { data: { status: "reporting" } }));
  await ok(admin.patch(`/api/findings/${shown}`, { data: { title: "Moved out of sight", systemId: other } }));
  await ok(admin.post(`/api/engagements/${id}/deliver`, { data: {} }));
  for (const text of await history()) expect(text).not.toMatch(/Moved out of sight|On the portal/);
});

test("a consultant learns nothing about what others test", async ({ as, later }) => {
  const admin = await as("admin");
  const consultant = await as("consultant");
  type Systems = { items: { id: string; key: string; engagements: number }[] };
  const theirs = (await ok<Systems>(consultant.get("/api/systems"))).items;
  expect(theirs.length).toBeGreaterThan(0);
  const e = await engagement(admin, later, [theirs[0]!.key]);
  const after = (await ok<Systems>(consultant.get("/api/systems"))).items;
  expect(after.find((s) => s.id === theirs[0]!.id)).toEqual(theirs[0]);

  // A system they can't see looks like one that isn't there.
  const hidden = e.ws.systems.find((s) => !theirs.some((t) => t.id === s.id))!;
  const mine = (await ok<{ items: { id: string; state: string }[] }>(consultant.get("/api/findings?scope=all"))).items.find((f) => f.state === "draft" || f.state === "triage")!;
  const r = await consultant.patch(`/api/findings/${mine.id}`, { data: { systemId: hidden.id } });
  expect(r.status()).toBe(400);
  expect(await r.text()).toContain("doesn't exist");
});

test("an agent can't add to a finding that a person approved", async ({ as, later }) => {
  const admin = await as("admin");
  const engagementId = (await engagementIds(admin))["PT-26-016"]!;
  const agents = await ok<{ id: string; name: string }[]>(admin.get("/api/agents"));
  const token = await ok<{ id: string; secret: string }>(admin.post(`/api/agents/${agents.find((a) => a.name === "Recon agent")!.id}/tokens`, { data: tokenFor("e2e guards", [engagementId]) }));
  later(async () => ok(admin.delete(`/api/agents/tokens/${token.id}`)));
  const agent = await as({ bearer: token.secret });
  const send = (affected: string[]) => ok<{ findingId: string; merged: boolean; addedAffected: number; message: string }>(agent.post(`/api/v1/engagements/${engagementId}/findings`, { data: { title: "Guards (e2e)", severity: "low", description: "x", fingerprint: `guards-${token.id}`, affected } }));
  const evidence = () => agent.post(`/api/v1/findings/${id}/evidence`, { data: { affected: ["https://later.example"], evidence: [{ kind: "text", body: "more" }] } });

  const { findingId: id } = await send(["https://a.example"]);
  later(async () => ok(admin.delete(`/api/findings/${id}`)));
  expect(await send(["https://b.example"])).toMatchObject({ findingId: id, merged: true, addedAffected: 1 });
  expect((await evidence()).ok()).toBe(true);
  // Not even to a draft, for somebody who didn't see what the agent added since.
  expect((await admin.post(`/api/findings/${id}/transition`, { data: { to: "draft" } })).status()).toBe(409);
  for (const to of ["draft", "in_review", "ready"]) {
    const { changedByAgent } = await ok<{ changedByAgent: { version: number } }>(admin.get(`/api/findings/${id}`));
    await ok(admin.post(`/api/findings/${id}/transition`, { data: { to, seen: changedByAgent.version } }));
    if (to !== "draft") expect((await evidence()).status(), to).toBe(409);
  }
  const again = await send(["https://c.example"]);
  expect(again).toMatchObject({ findingId: id, merged: true, addedAffected: 0 });
  expect(again.message).toContain("nothing was changed");
  const f = await ok<Finding>(admin.get(`/api/findings/${id}`));
  expect(f.affected).toEqual(["https://a.example", "https://b.example", "https://later.example"]);
  expect(f.evidence).toHaveLength(1);
});

test("two people moving a finding at once don't undo each other", async ({ as, later }) => {
  const admin = await as("admin");
  const e = await engagement(admin, later);
  const { id } = await newFinding(admin, e.id, { title: "Race", severity: "low" });
  const answers = await Promise.all(Array.from({ length: 5 }, () => move(admin, id, "in_review")));
  expect(answers.map((r) => r.status()).sort()).toEqual([200, 409, 409, 409, 409]);
});

test("a delivery happens once, with everything in it", async ({ as, later }) => {
  const admin = await as("admin");
  const e = await engagement(admin, later, [], true);
  const ids: string[] = [];
  for (const severity of ["high", "low"]) {
    const { id } = await newFinding(admin, e.id, { title: `Delivered ${severity}`, severity });
    for (const to of ["in_review", "ready"]) await ok(move(admin, id, to));
    ids.push(id);
  }
  const answers = await Promise.all([1, 2].map(() => admin.post(`/api/engagements/${e.id}/deliver`, { data: {} })));
  for (const r of answers) expect(r.ok(), await r.text()).toBe(true);
  const { reports } = await ok<{ reports: { number: number }[] }>(admin.get(`/api/engagements/${e.id}`));
  expect(reports.map((r) => r.number).sort()).toEqual([1, 2]);
  const found = await Promise.all(ids.map((id) => ok<Finding & { status: string }>(admin.get(`/api/findings/${id}`))));
  for (const f of found) expect(f).toMatchObject({ status: "open", releasedAt: expect.any(String), dueAt: expect.any(String) });

  // An older version comes back with its severity, and with the deadline that goes with it.
  const [high] = found;
  await ok(admin.patch(`/api/findings/${high!.id}`, { data: { severity: "low" } }));
  const lowered = await ok<Finding>(admin.get(`/api/findings/${high!.id}`));
  expect(lowered.dueAt! > high!.dueAt!).toBe(true);
  const versions = await ok<{ items: { number: number }[] }>(admin.get(`/api/findings/${high!.id}/versions`));
  const first = Math.min(...versions.items.map((v) => v.number));
  await ok(admin.post(`/api/findings/${high!.id}/versions/${first}/restore`));
  expect(await ok<Finding>(admin.get(`/api/findings/${high!.id}`))).toMatchObject({ severity: "high", dueAt: high!.dueAt });
});

test("a short list starts with the worst findings, and the export is the same list", async ({ as }) => {
  const admin = await as("admin");
  type List = { items: { id: string; severity: string; fullRef: string }[]; total: number; bySeverity: Record<string, number> };
  const all = await ok<List>(admin.get("/api/findings?scope=accepted&sort=severity&take=300"));
  const order = ["critical", "high", "medium", "low", "info"];
  const ranks = all.items.map((f) => order.indexOf(f.severity));
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  expect(Object.values(all.bySeverity).reduce((a, b) => a + b, 0)).toBe(all.total);
  const short = await ok<List>(admin.get("/api/findings?scope=accepted&sort=severity&take=3"));
  expect(short.items.map((f) => f.id)).toEqual(all.items.slice(0, 3).map((f) => f.id));
  expect(short.total).toBe(all.total);

  const query = "scope=accepted&severity=high,medium&status=open";
  const list = await ok<List>(admin.get(`/api/findings?${query}&take=300`));
  // The other severities keep their counts, for the buttons that choose them.
  expect(list.bySeverity).toEqual((await ok<List>(admin.get("/api/findings?scope=accepted&status=open"))).bySeverity);
  const csv = await (await admin.get(`/api/insights/export?${query}`)).text();
  expect(csv.trim().split("\n").length - 1).toBe(list.total);
  for (const f of list.items) expect(csv).toContain(f.fullRef);
});

test("saving a scope or a team doesn't undo what somebody else just saved", async ({ as, later }) => {
  const admin = await as("admin");
  const e = await engagement(admin, later);
  const save = (value: string, known: string[]) => admin.put(`/api/engagements/${e.id}/scope`, { data: { items: [{ kind: "url", value }], known } });
  const first = await ok<{ known: string[] }>(save("https://a.example", []));
  expect((await save("https://b.example", [])).status()).toBe(409);
  await ok(save("https://b.example", first.known));

  const { team } = await ok<{ team: { id: string; role: string }[] }>(admin.get(`/api/engagements/${e.id}`));
  const lead = { userId: team[0]!.id, role: "lead" };
  const other = { userId: e.ws.people.find((p) => p.id !== lead.userId)!.id, role: "tester" };
  const known = [`${lead.userId}:lead`];
  await ok(admin.put(`/api/engagements/${e.id}/team`, { data: { members: [lead, other], known } }));
  expect((await admin.put(`/api/engagements/${e.id}/team`, { data: { members: [lead], known } })).status()).toBe(409);
});

test("a team and its dates are saved together or not at all, by whoever runs the engagement", async ({ as, later }) => {
  const [admin, tester, consultant] = await Promise.all([as("admin"), as("tester"), as("consultant")]);
  const e = await engagement(admin, later);
  interface Detail { startDate: string | null; endDate: string | null; team: { id: string; name: string; role: string }[] }
  const now = async () => {
    const { startDate, endDate, team } = await ok<Detail>(admin.get(`/api/engagements/${e.id}`));
    return { dates: [startDate, endDate].map((d) => d?.slice(0, 10) ?? null), team: team.map((m) => `${m.name}:${m.role}`) };
  };
  const jonas = e.ws.people.find((p) => p.name === "Jonas Berg")!;
  const before = await now();
  const lead = { userId: (await ok<Detail>(admin.get(`/api/engagements/${e.id}`))).team[0]!.id, role: "lead" };
  const known = [`${lead.userId}:lead`];
  const save = (api: APIRequestContext, start: string | null, end: string | null, more = {}) => api.put(`/api/engagements/${e.id}/team`, { data: { members: [lead, { userId: jonas.id, role: "tester" }], known, dates: { start, end }, ...more } });

  // Neither the wrong dates nor a team somebody changed leaves half of it behind.
  expect((await save(admin, "2027-03-12", "2027-03-01")).status()).toBe(400);
  expect((await save(admin, "2027-03-01", "2027-03-12", { known: [] })).status()).toBe(409);
  // Sees it, but doesn't run it; and somebody who can't even see it.
  expect((await save(tester, "2027-03-01", "2027-03-12")).status()).toBe(403);
  expect((await save(consultant, "2027-03-01", "2027-03-12")).status()).toBe(404);
  expect(await now()).toEqual(before);

  await ok(save(admin, "2027-03-01", "2027-03-12"));
  expect(await now()).toEqual({ dates: ["2027-03-01", "2027-03-12"], team: [...before.team, "Jonas Berg:tester"] });

  // What each of them gets to plan with.
  interface Plan { engagements: { id: string; team: { id: string; role: string }[] }[]; people: { id: string; role: string }[]; bookings: { personId: string; engagementId: string; start: string; end: string }[] }
  const plan = (api: APIRequestContext) => ok<Plan>(api.get("/api/planning"));
  const [all, theirs, outside] = await Promise.all([plan(admin), plan(tester), plan(consultant)]);
  expect(all.engagements.map((x) => x.id)).toContain(e.id);
  expect(all.bookings).toContainEqual({ personId: jonas.id, engagementId: e.id, code: e.code, start: "2027-03-01", end: "2027-03-12" });
  expect(all.people[0]!.role).toBe("Pentester");
  expect(all.people.map((p) => p.role)).not.toContain("System owner");
  expect(theirs.engagements.every((x) => x.team.some((m) => m.id === jonas.id && m.role === "lead"))).toBe(true);
  expect(outside.people.length).toBeLessThanOrEqual(1);
  expect(outside.bookings.map((b) => b.engagementId)).not.toContain(e.id);
});

test("a custom field takes only what it is for", async ({ as, later }) => {
  const admin = await as("admin");
  const key = `guards_${Date.now()}`;
  const field = await ok<{ id: string }>(admin.post("/api/fields", { data: { entity: "engagement", key, label: "Budget", type: "number" } }));
  later(async () => ok(admin.delete(`/api/fields/${field.id}`)));
  const e = await engagement(admin, later);
  const save = (fields: Record<string, unknown>) => admin.patch(`/api/engagements/${e.id}`, { data: { fields } });
  const read = async () => (await ok<{ fields: Record<string, unknown> }>(admin.get(`/api/engagements/${e.id}`))).fields;
  expect((await save({ [key]: "a lot" })).status()).toBe(400);
  await ok(save({ [key]: "1200", nonsense: 1 }));
  expect(await read()).toEqual({ [key]: 1200 });
  await ok(save({ [key]: null }));
  expect((await read())[key]).toBeNull();
});

test("an attack path stays with its team, and never names a finding the report leaves out", async ({ as, later }) => {
  const admin = await as("admin");
  const e = await engagement(admin, later);
  const other = await engagement(admin, later);
  const secret = await newFinding(admin, e.id, { title: "Still in QA", severity: "high" });
  const foreign = await newFinding(admin, other.id, { title: "Another customer's finding", severity: "high" });
  const url = `/api/engagements/${e.id}/attack-paths`;
  const path = (steps: Record<string, unknown>[]) => ({ title: "Path", severity: "high", outcome: "Everything", steps });

  // Findings of other engagements are refused, also when the path is there already.
  expect((await admin.post(url, { data: path([{ findingId: foreign.id }]) })).status()).toBe(409);
  const { id } = await ok<{ id: string }>(admin.post(url, { data: path([{ title: "A step in words" }, { findingId: secret.id }]) }));
  const [saved] = (await ok<{ items: { updatedAt: string; steps: unknown[] }[] }>(admin.get(url))).items;
  expect((await admin.put(`/api/attack-paths/${id}`, { data: { ...path([{ findingId: foreign.id }]), known: saved!.updatedAt } })).status()).toBe(409);
  expect(saved!.steps).toHaveLength(2);

  // The report has what passed QA. A step that only was its finding goes with it.
  await ok(admin.post(`${url}/report`));
  await ok(admin.post(`${url}/report`));
  const report = async (drafts: 0 | 1) => {
    const r = await ok<{ sections: { title: string }[]; data: { attackPaths: { steps: { title: string; findingId: string | null }[] }[] } }>(admin.get(`/api/engagements/${e.id}/report?drafts=${drafts}`));
    expect(r.sections.filter((s) => s.title === "Attack paths")).toHaveLength(1);
    return r.data.attackPaths[0]!.steps;
  };
  expect(await report(0)).toEqual([{ title: "A step in words", text: "", findingId: null }]);
  expect(await report(1)).toHaveLength(2);

  // Whoever isn't on the team can't tell that it exists.
  for (const who of ["owner", "consultant"] as const) {
    const ctx = await as(who);
    expect((await ctx.get(url)).status(), who).toBe(404);
    expect((await ctx.post(url, { data: path([{ title: "x" }]) })).status(), who).toBe(404);
    expect((await ctx.put(`/api/attack-paths/${id}`, { data: { ...path([{ title: "x" }]), known: saved!.updatedAt } })).status(), who).toBe(404);
    expect((await ctx.delete(`/api/attack-paths/${id}`)).status(), who).toBe(404);
  }
});
