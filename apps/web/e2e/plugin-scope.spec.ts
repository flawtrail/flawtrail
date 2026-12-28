import type { APIRequestContext } from "@playwright/test";
import { type Agent, agentWith, use } from "./agent-helpers";
import { expect, test } from "./fixtures";
import { apiAs } from "./helpers";
import { installFile, pluginFile, remove, run } from "./plugin-helpers";

// The scope of an engagement that a plugin keeps up to date from another
// system, next to the targets that people wrote: whoever wrote one keeps it.

interface Target { kind: string; value: string; notes?: string; inScope: boolean }
interface Row extends Target { id: string; from: string | null; system: { id: string } | null }
interface Detail { scope: Row[]; scopeFrom: { id: string; name: string }[]; team: { id: string }[] }
interface Done { added?: number; removed?: number; changed?: number; code?: string; message?: string }

const ID = "e2e-assets";
const file = pluginFile(
  {
    id: ID,
    name: "Asset register",
    permissions: ["read:engagements", "write:scope"],
    views: [{ id: "main", title: "Assets", place: "sidebar", audience: "everyone" }],
    calls: ["sync", "leave"],
    tools: [{ id: "sync", title: "Update the scope", description: "Updates the scope.", level: "write", input: [{ key: "engagement", label: "Engagement", description: "Which one.", type: "engagement" }] }],
  },
  `{
    calls: {
      sync: ({ input }, s) => s.engagements.syncScope(input.id, input.targets).catch((e) => ({ code: e.code, message: e.message })),
      leave: ({ input }, s) => s.engagements.leaveScope(input).then(() => ({}), (e) => ({ code: e.code, message: e.message })),
    },
    tools: { sync: ({ engagement }, s) => s.engagements.syncScope(engagement, []) },
  }`,
  { main: { html: "<p>Assets</p>", css: "", script: "" } },
);

let admin: APIRequestContext, tester: APIRequestContext, owner: APIRequestContext, agent: Agent | undefined;
let id: string, filesWere: boolean;

const ok = async <T>(p: ReturnType<APIRequestContext["get"]>): Promise<T> => {
  const r = await p;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
};
const detail = (api = admin) => ok<Detail>(api.get(`/api/engagements/${id}`));
const list = async () => (await detail()).scope.map((s) => `${s.from ? "+" : ""}${s.inScope ? "in" : "out"} ${s.value}${s.notes ? ` (${s.notes})` : ""}`);
const sync = async (targets: unknown, api = admin, engagement = id) => {
  const { body } = await run(api, ID, { name: "sync", input: { id: engagement, targets } });
  return body.value as Done;
};
const save = (items: Target[], more: object = {}) => admin.put(`/api/engagements/${id}/scope`, { data: { items, ...more } });
const said = async () => (await ok<{ items: { action: string; metadata: Record<string, unknown> }[] }>(admin.get(`/api/engagements/${id}/activity`))).items.filter((a) => a.action === "updated_scope").map((a) => a.metadata);
const status = (to: string) => ok(admin.post(`/api/engagements/${id}/status`, { data: { status: to } }));

const target = (value: string, inScope = true, notes = ""): Target => ({ kind: "host", value, inScope, ...(notes && { notes }) });
const SHOP = target("shop.kelpie.example", true, "With the test account");
const ADMIN = target("admin.kelpie.example", false, "Fernlight runs it");

test.beforeAll(async ({ playwright, isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  const { baseURL } = test.info().project.use;
  [admin, tester, owner] = await Promise.all((["admin", "tester", "owner"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  filesWere = (await ok<{ policy: { files: boolean } }>(admin.get("/api/plugins"))).policy.files;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  await remove(admin, ID);
  await installFile(admin, file);
});
test.afterAll(async ({ isMobile }) => {
  if (isMobile) return;
  await remove(admin, ID);
  await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  await Promise.all([admin, tester, owner].map((c) => c.dispose()));
});
test.beforeEach(async () => {
  await admin.patch(`/api/plugins/${ID}`, { data: { enabled: true } });
  ({ id } = await ok<{ id: string }>(admin.post("/api/engagements", { data: { title: `Kelpie Pay (e2e ${Date.now()})`, type: "bug_bounty" } })));
  await status("active");
});
test.afterEach(async () => {
  if (agent) {
    await admin.delete(`/api/agents/tokens/${agent.tokenId}`);
    await agent.api.dispose();
    agent = undefined;
  }
  await admin.delete(`/api/engagements/${id}`);
});

test("a plugin adds, changes and removes its own targets, and never what people wrote", async () => {
  await ok(save([SHOP, ADMIN]));
  const given = [target("HTTPS://Shop.kelpie.example/"), target("admin.kelpie.example"), target("*.kelpie.example", true, "Our shops"), target("*.KELPIE.example"), target("old.kelpie.example", false)];
  // The shop is there already. About the admin pages they don't agree, so both are there. A target that is given twice comes in once.
  expect(await sync(given)).toEqual({ added: 3, removed: 0, changed: 0 });
  const [shop, theirs] = ["in shop.kelpie.example (With the test account)", "out admin.kelpie.example (Fernlight runs it)"];
  const now = [shop, "+in admin.kelpie.example", "+in *.kelpie.example (Our shops)", theirs, "+out old.kelpie.example"];
  expect(await list()).toEqual(now);
  expect((await detail()).scopeFrom).toMatchObject([{ id: ID, name: "Asset register" }]);
  expect(await sync(given)).toEqual({ added: 0, removed: 0, changed: 0 });
  expect(await said()).toHaveLength(2);

  // Other notes, another side, one new, and one that people say the same about now.
  expect(await sync([target("*.kelpie.example", true, "Only the shops"), target("admin.kelpie.example", false), target("new.kelpie.example"), target("old.kelpie.example")])).toEqual({ added: 2, removed: 1, changed: 1 });
  expect(await list()).toEqual([shop, "+in *.kelpie.example (Only the shops)", "+in new.kelpie.example", "+in old.kelpie.example", theirs]);
  expect((await said())[0]).toEqual({ plugin: ID, noLongerInScope: ["admin.kelpie.example"], nowInScope: expect.arrayContaining(["old.kelpie.example", "new.kelpie.example"]) });
  expect(await sync([target("*.kelpie.example"), target("old.kelpie.example"), target("new.kelpie.example")])).toEqual({ added: 0, removed: 0, changed: 1 });
  expect((await said())[0]).toEqual({ plugin: ID, otherNotes: 1 });

  // Nothing at all is an answer too. A plugin that got no answer doesn't call.
  expect(await sync([])).toEqual({ added: 0, removed: 3, changed: 0 });
  expect(await list()).toEqual([shop, theirs]);
});

test("what a plugin gives is checked before anything changes", async () => {
  await sync([target("shop.kelpie.example")]);
  const many = Array.from({ length: 1_001 }, (_, i) => target(`shop${i}.kelpie.example`));
  for (const wrong of [null, "shop.kelpie.example", [{ value: "x", inScope: true, kind: "planet" }], [target("  ")], [target("x".repeat(501))], [target("x", true, "x".repeat(2_001))], [{ ...target("x"), systemId: "y" }], many]) expect((await sync(wrong)).code, JSON.stringify(wrong)?.slice(0, 80)).toBe("invalid");
  expect(await list()).toEqual(["+in shop.kelpie.example"]);
  expect(await sync(many.slice(1))).toMatchObject({ added: 1_000, removed: 1 });
});

test("people choose the systems of its targets, and saving the page leaves the rest as it is", async () => {
  const { systems } = await ok<{ systems: { id: string; customerId: string | null }[] }>(admin.get("/api/workspace"));
  const system = systems.find((s) => !s.customerId)!.id;
  const { known } = await ok<{ known: string[] }>(save([SHOP]));
  await sync([target("*.kelpie.example"), target("old.kelpie.example")]);
  const [, all, old] = (await detail()).scope;

  // A fetch while the page is open isn't somebody else who changed it.
  await sync([target("*.kelpie.example", true, "Our shops"), target("new.kelpie.example", false)]);
  const kept = await ok<{ known: string[] }>(save([SHOP, ADMIN], { known, systems: [{ id: all!.id, systemId: system }, { id: old!.id, systemId: system }] }));
  expect(await list()).toEqual(["in shop.kelpie.example (With the test account)", "+in *.kelpie.example (Our shops)", "out admin.kelpie.example (Fernlight runs it)", "+out new.kelpie.example"]);
  expect((await detail()).scope.map((s) => s.system?.id ?? null)).toEqual([null, system, null, null]);
  expect(kept.known).toHaveLength(2);
  // The system stays when the plugin comes again.
  await sync([target("*.kelpie.example", true, "Every shop"), target("new.kelpie.example", false)]);
  expect((await detail()).scope[1]).toMatchObject({ notes: "Every shop", system: { id: system } });

  // Somebody else still is.
  expect((await save([SHOP], { known })).status()).toBe(409);
  // Written by people from now on, so it isn't there twice, and the plugin doesn't bring it back.
  await ok(save([SHOP, target("new.kelpie.example", false, "Ask first")], { known: kept.known }));
  expect(await sync([target("*.kelpie.example"), target("new.kelpie.example", false)])).toMatchObject({ added: 0 });
  expect(await list()).toEqual(["in shop.kelpie.example (With the test account)", "+in *.kelpie.example", "out new.kelpie.example (Ask first)"]);
});

test("only for whoever may change the scope, while there is something to test", async ({ playwright, baseURL }) => {
  const { users } = await ok<{ users: { id: string; name: string }[] }>(admin.get("/api/users"));
  const [lead] = (await detail()).team;
  const jonas = users.find((u) => u.name === "Jonas Berg")!.id;
  const given = [target("shop.kelpie.example")];
  // Not on the team, and then on it, where a tester tests and the lead decides what.
  expect(await sync(given, owner)).toMatchObject({ code: "not_found" });
  await ok(admin.put(`/api/engagements/${id}/team`, { data: { members: [{ userId: lead!.id, role: "lead" }, { userId: jonas, role: "tester" }] } }));
  expect(await sync(given, tester)).toMatchObject({ code: "forbidden", message: "Only somebody who can change the scope of the engagement can do this." });
  expect((await run(tester, ID, { name: "leave", input: id })).body.value).toMatchObject({ code: "forbidden" });
  agent = await agentWith(playwright, baseURL!, admin, "write", [id]);
  await sync(given);
  expect((await use(agent.api, `${ID}_sync`, { engagement: id })).error).toContain("Only somebody who can change the scope");
  // It reads the targets as they are, whoever they are from.
  expect((await use(agent.api, "get_engagement", { engagementId: id })).text).toContain("shop.kelpie.example");

  await admin.patch(`/api/engagements/${id}`, { data: { pluginsExcluded: true } });
  expect(await sync([])).toMatchObject({ code: expect.stringMatching(/forbidden|not_found|conflict/) });
  await admin.patch(`/api/engagements/${id}`, { data: { pluginsExcluded: false } });
  expect(await sync([], admin, "nothing-here")).toMatchObject({ code: "not_found" });

  await status("cancelled");
  expect(await sync([])).toMatchObject({ code: "conflict" });
  expect(await list()).toEqual(["in shop.kelpie.example"]);
  await status("planned");
  expect(await list()).toEqual(["+in shop.kelpie.example"]);
});

test("an agent gets all of a long scope, and nothing as in scope that somebody put out of it", async ({ playwright, baseURL }) => {
  await ok(save([target("shop7.kelpie.example", false, "Ours")]));
  await sync(Array.from({ length: 250 }, (_, i) => target(`shop${i}.kelpie.example`, true, "Severity up to high")));
  agent = await agentWith(playwright, baseURL!, admin, "read", [id]);
  const { text, value } = await use(agent.api, "get_engagement", { engagementId: id });
  const scope = (value ?? JSON.parse(text)).scope as { in: Target[]; out: Target[]; alsoIn: string[]; alsoOut: string[]; note: string };
  expect(scope.in).toHaveLength(100);
  expect(scope.in[0]).toMatchObject({ value: "shop0.kelpie.example", notes: "Severity up to high" });
  expect(scope.alsoIn).toHaveLength(149);
  expect([...scope.in.map((t) => t.value), ...scope.alsoIn]).not.toContain("shop7.kelpie.example");
  expect(scope).toMatchObject({ out: [{ value: "shop7.kelpie.example" }], alsoOut: [], note: expect.stringContaining("count just as much") });
});

test("a delivered engagement keeps the scope it was delivered with", async () => {
  await sync([target("shop.kelpie.example")]);
  await ok(admin.post(`/api/engagements/${id}/deliver`, { data: { force: true } }));
  expect(await sync([])).toEqual({ code: "conflict", message: "This engagement is delivered, so its scope stays as it is." });
  expect(await list()).toEqual(["in shop.kelpie.example"]);
  await status("closed");
});

test("its targets stay when it stops, and are people's to change", async () => {
  await sync([target("shop.kelpie.example"), target("old.kelpie.example", false)]);
  // Turned off for a moment: what nobody changed is its own again afterwards.
  await admin.patch(`/api/plugins/${ID}`, { data: { enabled: false } });
  expect(await list()).toEqual(["in shop.kelpie.example", "out old.kelpie.example"]);
  await ok(save([target("shop.kelpie.example"), target("old.kelpie.example", false, "Gone since May")]));
  await admin.patch(`/api/plugins/${ID}`, { data: { enabled: true } });
  expect(await list()).toEqual(["+in shop.kelpie.example", "out old.kelpie.example (Gone since May)"]);

  // It lets go of them itself, and people change one. When it comes back, the other one is its own again.
  await sync([target("shop.kelpie.example"), target("api.kelpie.example")]);
  expect((await run(admin, ID, { name: "leave", input: id })).body.value).toEqual({});
  expect((await detail()).scopeFrom).toEqual([]);
  expect(await list()).toEqual(["in shop.kelpie.example", "in api.kelpie.example", "out old.kelpie.example (Gone since May)"]);
  await ok(save([target("shop.kelpie.example"), target("api.kelpie.example", true, "Only version 2"), target("old.kelpie.example", false, "Gone since May")]));
  expect(await sync([target("shop.kelpie.example"), target("api.kelpie.example")])).toEqual({ added: 0, removed: 0, changed: 0 });
  expect(await list()).toEqual(["+in shop.kelpie.example", "in api.kelpie.example (Only version 2)", "out old.kelpie.example (Gone since May)"]);
  expect(await sync([])).toMatchObject({ removed: 1 });

  await sync([target("new.kelpie.example")]);
  await remove(admin, ID);
  try {
    expect(await list()).toEqual(["in api.kelpie.example (Only version 2)", "in new.kelpie.example", "out old.kelpie.example (Gone since May)"]);
  } finally {
    await installFile(admin, file);
  }
});
