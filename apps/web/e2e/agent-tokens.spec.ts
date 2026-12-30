import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { db, and, count, holds, there, contains, or } from "@flawtrail/db";
import { tokenFor, use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, test } from "./fixtures";
import { apiAs } from "./helpers";

// Settings, Agents and API keys: an agent and its key are made in one dialog,
// with what it can do and where, and so is a key of one's own. Then the key is
// used for that, and for more. What each key can do and what it reaches is in
// test/agent-tokens.test.ts and test/own-keys.test.ts.

const mark = randomBytes(3).toString("hex");
const NAME = `Night scanner ${mark}`;
const contexts: APIRequestContext[] = [];
let admin: APIRequestContext;
let withKey: (secret: string) => Promise<APIRequestContext>;
let shop: { id: string; code: string; title: string };
let bank: { id: string; code: string; title: string };
let roleId = "";

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  contexts.push(admin);
  withKey = async (secret) => {
    const c = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
    contexts.push(c);
    return c;
  };
  const make = (code: string, title: string) => db.Engagement.select("id", "code", "title").create({ code: `${code}-${randomBytes(3).toString("hex")}`, title: `${title} ${mark}`, type: "web_app", status: "active", label: "internal" });
  shop = await make("TKA", "Webshop");
  bank = await make("TKB", "Bank");
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  await db.ApiToken.where((t) => contains(t.name, mark)).deleteAndCount();
  // Agents first: people who own one stay as long as it is there.
  const made = await db.User.where((u) => contains(u.name, mark)).orderBy((u) => u.kind.asc()).select("id").all();
  const ids = made.map((u) => u.id);
  await db.Engagement.where((e) => or(e.id.in([shop.id, bank.id]), e.createdById.in(ids), contains(e.title, mark))).deleteAndCount();
  await db.ActivityEvent.where((a) => a.actorId.in(ids)).deleteAndCount();
  await db.User.where((u) => u.ownerId.in(ids)).updateAndCount({ ownerId: null });
  await db.User.where((u) => u.id.in(ids)).deleteAndCount();
  if (roleId) there(await db.Role.where({ id: roleId }).deleteFirst());
  roleId = "";
});

/** Somebody with only this, and their session. */
async function someone(baseURL: string, playwright: Parameters<typeof apiAs>[0], permissions: string[]) {
  const role = await db.Role.create({ key: `e2e-${mark}`, name: `Role ${mark}`, permissions });
  roleId = role.id;
  const [name, email, password] = [`Tester ${mark}`, `tester-${mark}@e2e.example`, randomBytes(18).toString("base64url")];
  const { id } = (await (await admin.post("/api/users", { data: { email, password, name, roleId } })).json()) as { id: string };
  const api = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL } });
  contexts.push(api);
  expect((await api.post("/api/auth/login", { data: { email, password } })).status()).toBe(200);
  return { id, name, email, password, api };
}
/** From ten minutes after signing in, a new key asks for the password. */
const signedInAWhileAgo = (userId: string) => db.UserSession.where({ userId }).updateAndCount({ authenticatedAt: new Date(Date.now() - 11 * 60_000) });
const me = async (api: APIRequestContext) => ((await (await api.get("/api/auth/me")).json()) as { user: { id: string } }).user.id;
const secretIn = async (page: Page) => (await page.getByRole("dialog").locator("code").first().innerText()).trim();
const codes = async (api: APIRequestContext) => ((await (await api.get("/api/v1/engagements")).json()) as { code: string }[]).map((e) => e.code).sort();
/** Those made here. The seeded ones are other tests'. */
const ours = async (api: APIRequestContext) => (await codes(api)).filter((c) => c === shop.code || c === bank.code);

test("an agent whose key creates engagements, in one dialog", async ({ page }) => {
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New agent" });
  const create = dialog.getByRole("button", { name: "Create agent" });
  await expect(create).toBeDisabled();
  await expect(dialog.getByText("Enter a name first.")).toBeVisible();
  await dialog.getByLabel("Name", { exact: true }).fill(NAME);

  // Reading can't be left out, and creating engagements has to be chosen.
  const box = (name: string) => dialog.getByRole("checkbox", { name, exact: true });
  await expect(box("Read")).toBeDisabled();
  for (const on of ["Submit findings", "Write to the activity log", "Import scans"]) await expect(box(on)).toBeChecked();
  await expect(box("Create engagements")).not.toBeChecked();
  await dialog.getByText("Write to the activity log").click();

  // Only where it is ticked: nothing ticked is no key.
  await expect(dialog.getByRole("radio", { name: "Selected engagements" })).toBeChecked();
  await expect(create).toBeDisabled();
  await expect(dialog.getByText("Select at least one engagement.")).toBeVisible();
  await dialog.getByText("Create engagements", { exact: true }).click();
  await expect(create).toBeEnabled();
  if (await dialog.getByLabel("Find an engagement").count()) await dialog.getByLabel("Find an engagement").fill(shop.code);
  await dialog.getByText(shop.title).click();
  await expectNoHorizontalOverflow(page);
  await create.click();

  const done = page.getByRole("dialog", { name: "Copy your API key" });
  await expect(done).toContainText(`${NAME} can read, submit findings, import scans and create engagements. The key works in ${shop.code}.`);
  const secret = await secretIn(page);
  expect(secret).toMatch(/^sk_/);
  for (const [way, part] of [["Claude Code", "claude mcp add"], ["Other AI agents", '"mcpServers"'], ["Script", "export FLAWTRAIL_TOKEN="]] as const) {
    await done.getByText(way, { exact: true }).click();
    await expect(done.locator("pre")).toContainText(part);
    await expect(done.locator("pre")).toContainText(secret);
  }
  // A press beside it doesn't lose the key.
  await page.mouse.click(2, 2);
  await expect(done).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await done.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(secret)).toHaveCount(0);

  const agent = await withKey(secret);
  expect(await codes(agent)).toEqual([shop.code]);
  expect((await (await agent.get("/api/v1/me")).json()).token).toMatchObject({ may: ["findings", "imports", "engagements"], engagementIds: [shop.id] });
  const res = await agent.post("/api/v1/engagements", { data: { title: `Portal ${mark}`, type: "web_app", customer: "own", scope: [{ kind: "url", value: "https://portal.example.com" }] } });
  expect(res.status(), await res.text()).toBe(201);
  const made = (await res.json()) as { engagementId: string; code: string };
  expect(await codes(agent)).toEqual([made.code, shop.code].sort());
  expect((await agent.post(`/api/v1/engagements/${made.engagementId}/notes`, { data: { body: "Hello" } })).status()).toBe(403);
  // The others stay closed to it, and somebody leads what it made.
  expect((await agent.get(`/api/v1/engagements/${bank.id}`)).status()).toBe(404);
  expect(await db.EngagementMember.where({ engagementId: made.engagementId }).orderBy((e) => e.role.asc()).select("role").all()).toEqual([{ role: "agent" }, { role: "lead" }]);
});

test("all engagements is what the owner can write in, and new ones come along", async ({ page, baseURL, playwright }) => {
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New agent" });
  await dialog.getByLabel("Name", { exact: true }).fill(NAME);
  await dialog.getByText("All engagements", { exact: true }).click();
  await expect(dialog.getByText(/^Every engagement .+ can write in, including new ones\./)).toBeVisible();
  await dialog.getByRole("button", { name: "Create agent" }).click();
  await expect(page.getByRole("dialog", { name: "Copy your API key" })).toContainText(/The key works in every engagement .+ can write in\./);
  const agent = await withKey(await secretIn(page));
  await page.getByRole("button", { name: "Done" }).click();

  // On no team, and it opens them all the same. One that is created now is there at once.
  const { id } = there(await db.User.where({ name: NAME }).select("id").first());
  expect(await count(db.EngagementMember.where({ userId: id }))).toBe(0);
  expect(await ours(agent)).toEqual([shop.code, bank.code].sort());
  const later = await db.Engagement.create({ code: `TKC-${mark}`, title: `Later ${mark}`, type: "api", status: "active", label: "internal" });
  expect(await codes(agent)).toContain(later.code);
  expect((await use(agent, "submit_finding", { engagementId: later.id, title: `Open redirect ${mark}`, description: "x" })).error).toBeUndefined();
  expect(await db.EngagementMember.where({ userId: id }).select("engagementId", "role").all()).toEqual([{ engagementId: later.id, role: "agent" }]);

  // It has another owner now, who can write in one of them, and so it reaches that one.
  const tester = await someone(baseURL!, playwright, ["findings.write"]);
  await db.EngagementMember.create({ engagementId: shop.id, userId: tester.id, role: "tester" });
  expect((await admin.patch(`/api/agents/${id}`, { data: { ownerId: tester.id } })).status()).toBe(200);
  expect(await codes(agent)).toEqual([shop.code]);
  // Without an active owner it reaches nothing at all.
  there(await db.User.where({ id: tester.id }).updateFirst({ isActive: false }));
  expect((await agent.get("/api/v1/me")).status()).toBe(401);
});

test("another key is one press from its row, and stops when it is revoked", async ({ page }) => {
  const { id } = (await (await admin.post("/api/agents", { data: { name: NAME, ownerId: await me(admin) } })).json()) as { id: string };
  await db.EngagementMember.create({ engagementId: shop.id, userId: id, role: "agent" });
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: `Add API key for ${NAME}` }).click();
  const dialog = page.getByRole("dialog", { name: `New API key for ${NAME}` });
  // Where the agent is already is ticked, and can be left out like any other.
  await expect(dialog.getByRole("checkbox", { name: shop.title })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: shop.title })).toBeEnabled();
  for (const off of ["Submit findings", "Write to the activity log", "Import scans"]) await dialog.getByText(off).click();
  await dialog.getByRole("button", { name: "Create API key" }).click();
  await page.getByRole("dialog", { name: "Copy your API key" }).waitFor();
  const agent = await withKey(await secretIn(page));
  await page.getByRole("button", { name: "Done" }).click();

  expect(await codes(agent)).toEqual([shop.code]);
  const res = await agent.post(`/api/v1/engagements/${shop.id}/findings`, { data: { title: "X", severity: "low", description: "x" } });
  expect(res.status()).toBe(403);
  expect(await res.text()).toContain("is read-only");
  expect((await use(agent, "create_engagement", { title: "X", type: "api" })).error).toContain("is read-only");

  await page.getByRole("row", { name: new RegExp(NAME) }).getByText(NAME).click();
  const sheet = page.getByRole("dialog", { name: NAME });
  await expect(sheet.getByText(`Can read. Only ${shop.code}.`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await sheet.getByRole("button", { name: "Revoke Default" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(sheet.getByText("Revoked", { exact: true })).toBeVisible();
  expect((await agent.get("/api/v1/me")).status()).toBe(401);
});

test("a key of one's own acts as that person, and an administrator sees and revokes it", async ({ page, browser, baseURL, playwright }) => {
  const rule = (await (await admin.get("/api/agents/connections")).json()) as { everybody: boolean };
  await admin.patch("/api/agents/connections", { data: { everybody: true } });
  const tester = await someone(baseURL!, playwright, ["findings.write"]);
  await db.EngagementMember.create({ engagementId: shop.id, userId: tester.id, role: "tester" });
  const theirs = await browser.newContext({ baseURL: baseURL!, storageState: await tester.api.storageState(), viewport: page.viewportSize() });
  try {
    const own = await theirs.newPage();
    await signedInAWhileAgo(tester.id);
    await own.goto("/settings/account");
    await hydrated(own);
    await own.getByRole("button", { name: "New API key" }).click();
    const dialog = own.getByRole("dialog", { name: "New API key" });
    await dialog.getByLabel("Name", { exact: true }).fill(`Import ${mark}`);
    // What they can't do themselves isn't there to choose.
    for (const on of ["Submit findings", "Write to the activity log"]) await expect(dialog.getByRole("checkbox", { name: on })).toBeChecked();
    for (const off of ["Import scans", "Create engagements"]) await expect(dialog.getByRole("checkbox", { name: off })).toHaveCount(0);
    await expect(dialog.getByRole("checkbox", { name: bank.title })).toHaveCount(0);
    await dialog.getByText(shop.title).click();
    await expect(dialog.getByText("Enter your password.")).toBeVisible();
    await dialog.getByLabel("Your password").fill("not this one");
    await dialog.getByRole("button", { name: "Create API key" }).click();
    const wrong = own.getByRole("status").filter({ hasText: "password isn't right" });
    await expect(wrong).toBeVisible();
    // It says so without covering the button that tries again.
    const create = (await dialog.getByRole("button", { name: "Create API key" }).boundingBox())!;
    await expect.poll(async () => { const at = (await wrong.boundingBox())!; return at.y + at.height <= create.y || at.x >= create.x + create.width; }).toBe(true);
    await dialog.getByLabel("Your password").fill(tester.password);
    await expectNoHorizontalOverflow(own);
    await dialog.getByRole("button", { name: "Create API key" }).click();
    const done = own.getByRole("dialog", { name: "Copy your API key" });
    await expect(done).toContainText(`With this key you can read, submit findings and write to the activity log. The key works in ${shop.code}.`);
    const secret = await secretIn(own);
    await expectNoHorizontalOverflow(own);
    await done.getByRole("button", { name: "Done" }).click();
    await expect(own.getByRole("list", { name: "API keys" })).toContainText(`Import ${mark}`);
    await expect(own.getByText(secret)).toHaveCount(0);

    // A draft of theirs, and nobody has to accept it first.
    const key = await withKey(secret);
    expect(await codes(key)).toEqual([shop.code]);
    const sent = await key.post(`/api/v1/engagements/${shop.id}/findings`, { data: { title: `Open redirect ${mark}`, severity: "low", description: "x" } });
    expect(sent.status(), await sent.text()).toBe(201);
    expect(await db.Finding.where({ engagementId: shop.id }).select("createdById", "state").first()).toEqual({ createdById: tester.id, state: "draft" });
    // It opens nothing but the REST API: no page's, no keys, and no AI agent signs in with it.
    for (const path of ["/api/account", "/api/account/keys", "/api/findings", "/api/agents", "/api/users", `/api/engagements/${shop.id}`]) expect((await key.get(path)).status(), path).toBe(401);
    for (const path of ["/api/account/keys", "/api/agents"]) expect((await key.post(path, { data: { name: "Another", ...tokenFor("x", "all") }, headers: { origin: baseURL! } })).status(), path).toBe(401);
    expect((await key.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" }, headers: { accept: "application/json, text/event-stream" } })).status()).toBe(403);

    // The rule stops it, and starts it again.
    await page.goto("/settings/agents");
    const row = page.getByRole("list", { name: "API keys" }).getByRole("listitem").filter({ hasText: `Import ${mark}` });
    await expect(row).toContainText(`for ${tester.name}`);
    await expect(row).toContainText(`Can read, submit findings and write to the activity log. Only ${shop.code}.`);
    const RULE = "Everybody who writes findings can create API keys and connect apps";
    await page.getByText(RULE).first().click();
    await expect(row).toContainText("Not working");
    expect((await key.get("/api/v1/me")).status()).toBe(401);
    expect((await tester.api.post("/api/account/keys", { data: { ...tokenFor("x", "all"), password: tester.password } })).status()).toBe(403);
    await page.getByText(RULE).first().click();
    await expect(row).not.toContainText("Not working");
    expect((await key.get("/api/v1/me")).status()).toBe(200);

    await expectNoHorizontalOverflow(page);
    await row.getByRole("button", { name: `Revoke Import ${mark}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke", exact: true }).click();
    await expect(row).toHaveCount(0);
    expect((await key.get("/api/v1/me")).status()).toBe(401);
    // Whose it was is in the audit log, made and revoked.
    const log = await db.ActivityEvent.where((a) => and(a.action.in(["issued_token", "revoked_token"]), holds(a.metadata, { name: `Import ${mark}` }))).orderBy((a) => a.createdAt.asc()).select("action", "actorId").all();
    expect(log).toEqual([{ action: "issued_token", actorId: tester.id }, { action: "revoked_token", actorId: await me(admin) }]);
  } finally {
    await theirs.close();
    await admin.patch("/api/agents/connections", { data: rule });
  }
});

test("a new password ends the keys of one's own, and nobody has another's in hand", async ({ baseURL, playwright }) => {
  const rule = (await (await admin.get("/api/agents/connections")).json()) as { everybody: boolean };
  await admin.patch("/api/agents/connections", { data: { everybody: true } });
  try {
    const tester = await someone(baseURL!, playwright, ["findings.write"]);
    await db.EngagementMember.create({ engagementId: shop.id, userId: tester.id, role: "tester" });
    const ask = (more: object) => tester.api.post("/api/account/keys", { data: { ...tokenFor(`Own ${mark}`, [shop.id]), rights: ["findings"], password: tester.password, ...more } });
    // A session from a while ago isn't enough, and nor is asking for more than they have.
    await signedInAWhileAgo(tester.id);
    expect((await ask({ password: "" })).ok()).toBe(false);
    for (const rights of [["imports"], ["engagements"], ["findings", "imports"]]) expect((await ask({ rights })).status(), rights.join()).toBe(403);
    expect((await ask({ engagementIds: [bank.id] })).status()).toBe(409);
    expect(await count(db.ApiToken.where({ userId: tester.id }))).toBe(0);

    const { id, secret } = (await (await ask({})).json()) as { id: string; secret: string };
    const key = await withKey(secret);
    expect(await codes(key)).toEqual([shop.code]);
    // An administrator who doesn't have one of theirs here can't revoke it as their own.
    expect((await admin.delete(`/api/account/keys/${id}`)).status()).toBe(404);
    expect(JSON.stringify([await (await tester.api.get("/api/account/keys")).json(), await (await admin.get("/api/agents/keys")).json()])).not.toContain(secret);

    const next = randomBytes(18).toString("base64url");
    const changed = await tester.api.post("/api/account/password", { data: { current: tester.password, next } });
    expect(changed.ok(), await changed.text()).toBe(true);
    expect((await key.get("/api/v1/me")).status()).toBe(401);
  } finally {
    await admin.patch("/api/agents/connections", { data: rule });
  }
});

test("nobody gives a key more than they have, or has it create engagements for somebody else", async ({ playwright, baseURL }) => {
  const keeper = await someone(baseURL!, playwright, ["findings.write", "agents.manage"]);
  const boss = await me(admin);
  expect(await (await keeper.api.get("/api/agents/options")).json()).toMatchObject({ plans: false, engagements: [] });

  const refused = async (status: number, body: object, part: string) => {
    const r = await keeper.api.post("/api/agents", { data: { name: `${NAME} x`, ownerId: boss, token: { ...tokenFor("t", [shop.id]), ...body } } });
    expect(r.status(), await r.text()).toBe(status);
    expect(await r.text()).toContain(part);
  };
  await refused(403, { rights: ["engagements"], engagementIds: [] }, "You can't create engagements yourself");
  await refused(409, {}, "You can no longer add the agent");
  await refused(400, { engagementIds: [] }, "Select at least one engagement");
  // All that somebody else can write in is theirs to give away.
  await refused(403, { all: true, engagementIds: [] }, "can give this agent access to all their engagements");
  // Refused means that no agent was made either.
  expect(await count(db.User.where({ name: `${NAME} x` }))).toBe(0);

  // The administrator's agent creates engagements in their name. The keeper can't point it at anybody else.
  const { id, token } = (await (await admin.post("/api/agents", { data: { name: NAME, ownerId: boss, token: { ...tokenFor("t", []), rights: ["engagements"] } } })).json()) as { id: string; token: { secret: string } };
  const other = await keeper.api.patch(`/api/agents/${id}`, { data: { ownerId: keeper.id } });
  expect(other.status(), await other.text()).toBe(403);
  // When its owner can't create any more, it says what to do.
  expect((await admin.patch(`/api/agents/${id}`, { data: { ownerId: keeper.id } })).status()).toBe(200);
  const res = await (await withKey(token.secret)).post("/api/v1/engagements", { data: { title: `No ${mark}`, type: "api", customer: "own" } });
  expect(res.status()).toBe(403);
  expect(await res.text()).toContain(`${keeper.name} owns this agent and can't create engagements`);
});

test("a key that opens all its owner can write in isn't pointed at somebody with more", async ({ playwright, baseURL }) => {
  const keeper = await someone(baseURL!, playwright, ["findings.write", "agents.manage"]);
  // An agent of their own, with a key that follows them. Then it is given to the administrator.
  const made = await keeper.api.post("/api/agents", { data: { name: NAME, ownerId: keeper.id, token: { ...tokenFor("t", "all"), rights: [] } } });
  expect(made.status(), await made.text()).toBe(201);
  const { id, token } = (await made.json()) as { id: string; token: { secret: string } };
  const agent = await withKey(token.secret);
  expect(await codes(agent)).toEqual([]);
  expect((await keeper.api.patch(`/api/agents/${id}`, { data: { ownerId: await me(admin) } })).status()).toBe(403);
  expect(await codes(agent)).toEqual([]);
});
