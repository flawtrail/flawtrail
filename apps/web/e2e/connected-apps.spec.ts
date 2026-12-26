import { exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { encryptSecret, hashPassword, prisma } from "@flawtrail/db";
import { newTotpSecret, totpCode, totpStep } from "../server/utils/totp";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { McpClient } from "./mcp-client";

// Connecting an app by signing in, as a real MCP client does it, and everything
// somebody could try with what goes over the wire. Works with people of its own
// and removes them and their agents afterwards.
test.use({ storageState: { cookies: [], origins: [] } });

interface Person {
  id: string;
  name: string;
  email: string;
  password: string;
}
const people: string[] = [];
const contexts: APIRequestContext[] = [];
const clients: McpClient[] = [];
let baseURL: string;
let newContext: (o?: object) => Promise<APIRequestContext>;
let engagements: { id: string; code: string; title: string }[];

test.beforeAll(async () => {
  seedAdmin(); // loads .env, so the database address is known
  engagements = await prisma.engagement.findMany({ where: { code: { in: ["KYST-26-001", "PT-26-016", "PT-27-001"] } }, orderBy: { code: "asc" }, select: { id: true, code: true, title: true } });
  expect(engagements).toHaveLength(3);
});
test.beforeEach(({ playwright, baseURL: url }) => {
  baseURL = url!;
  newContext = async (o = {}) => {
    const c = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, ...o });
    contexts.push(c);
    return c;
  };
});
test.afterEach(async () => {
  for (const c of clients.splice(0)) c.stop();
  for (const c of contexts.splice(0)) await c.dispose();
  const owners = people.splice(0);
  const ids = [...owners, ...(await prisma.user.findMany({ where: { ownerId: { in: owners } }, select: { id: true } })).map((u) => u.id)];
  await prisma.finding.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.activityEvent.deleteMany({ where: { actorId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await letEverybody(false);
});

const letEverybody = (connectApps: boolean) => prisma.orgSettings.update({ where: { id: "org" }, data: { connectApps } });

/** Somebody who tests in the first two of the three engagements, or in none. */
async function newPerson(data: { role?: string; totpSecret?: string; nowhere?: boolean } = {}): Promise<Person> {
  const password = randomBytes(18).toString("base64url");
  const role = await prisma.role.findUniqueOrThrow({ where: { key: data.role ?? "pentester" } });
  const user = await prisma.user.create({
    data: {
      email: `connect-${randomBytes(6).toString("hex")}@e2e.example`,
      name: "Robin Connect",
      roleId: role.id,
      passwordHash: await hashPassword(password),
      ...(data.totpSecret && { totpSecret: encryptSecret(data.totpSecret), totpSince: new Date() }),
      memberships: { create: (data.nowhere ? [] : engagements.slice(0, 2)).map((e) => ({ engagementId: e.id, role: "tester" })) },
    },
  });
  people.push(user.id);
  return { id: user.id, name: user.name, email: user.email, password };
}
async function signedIn(p: Person): Promise<APIRequestContext> {
  const c = await newContext({ extraHTTPHeaders: { origin: baseURL } });
  expect((await c.post("/api/auth/login", { data: { email: p.email, password: p.password } })).status()).toBe(200);
  return c;
}
async function newClient(name?: string, redirectUri?: string): Promise<McpClient> {
  const c = await McpClient.start(await newContext(), `${baseURL}/api/mcp`, name, redirectUri);
  clients.push(c);
  return c;
}

const choice = (change: object = {}) => ({ answer: "allow", engagementIds: [engagements[0]!.id], scope: "write", days: 90, ...change });
const everywhere = (change: object = {}) => choice({ everywhere: true, engagementIds: [], ...change });
/** Presses Allow without a browser. */
const press = (me: APIRequestContext, url: string, body: object = choice()) => me.post("/api/oauth/authorize", { data: { ...body, request: new URL(url).search } });
async function codeFor(me: APIRequestContext, app: McpClient, body?: object): Promise<string> {
  const res = await press(me, app.authorizeUrl(), body);
  expect(res.status(), await res.text()).toBe(200);
  return app.check(((await res.json()) as { to: string }).to).get("code")!;
}
/** Somebody with an app that is connected. */
async function connected(body?: object, person?: Person) {
  await letEverybody(true);
  const p = person ?? (await newPerson());
  const me = await signedIn(p);
  const app = await newClient();
  await app.keep(await app.redeem(await codeFor(me, app, body)));
  return { p, me, app };
}

interface Sent {
  fileId: string;
  kind: string;
  width: number | null;
  height: number | null;
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
/** Runs the command an app was given, on a file. What the server said comes back. */
async function run<T>(command: string, folder: string, name: string, data: Buffer): Promise<T> {
  const file = join(folder, name);
  await writeFile(file, data);
  const said = await new Promise<string>((resolve, reject) => exec(command.replace("<file>", file), (e, out, err) => (e ? reject(new Error(err)) : resolve(out))));
  return JSON.parse(said) as T;
}
const problem = async (res: { json(): Promise<unknown> }) => ((await res.json()) as { error: string }).error;
const connectionOf = (p: Person) => prisma.agentConnection.findFirstOrThrow({ where: { userId: p.id }, orderBy: { createdAt: "desc" } });
const listed = async (app: McpClient) => (await app.tool<{ engagements: { code: string; acceptsSubmissions: boolean }[] }>("list_engagements")).engagements;

async function typePassword(page: Page, p: Person) {
  await page.getByLabel("Email").fill(p.email);
  await page.getByLabel("Password").fill(p.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("connect an app: sign in with a second step, choose, allow, and it works until it is ended", async ({ page }) => {
  const secret = newTotpSecret();
  const p = await newPerson({ totpSecret: secret });
  await letEverybody(true);
  const app = await newClient();
  const url = app.authorizeUrl();

  await page.goto(url);
  await expect(page).toHaveURL(/\/login\?next=/);
  await typePassword(page, p);
  await expect(page.getByRole("heading", { level: 1, name: "Enter your code" })).toBeVisible();
  await page.getByLabel("Code").fill(totpCode(secret, totpStep()));
  await page.getByRole("button", { name: "Continue" }).click();

  // Exactly the page they were sent to.
  await expect(page.getByRole("heading", { level: 1, name: "Connect Claude Code?" })).toBeVisible();
  expect([...new URL(page.url()).searchParams]).toEqual([...new URL(url).searchParams]);
  await expect(page.getByText("Nobody has checked that name")).toBeVisible();
  await expect(page.getByText("This computer", { exact: true })).toBeVisible();
  await expect(page.getByText(p.name)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // Nothing is chosen for them, and only what they can write in is offered.
  const boxes = page.getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) await expect(box).not.toBeChecked();
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  await expect(allow).toBeDisabled();
  await page.getByText(engagements[0]!.title).click();
  // What it says fits what is chosen.
  const waits = page.getByText("What it submits waits in triage"), cannot = page.getByText("It can't submit or change anything.");
  await page.getByText("Read only", { exact: true }).click();
  await expect(cannot).toBeVisible();
  await expect(waits).toHaveCount(0);
  await page.getByText("Read and submit", { exact: true }).click();
  await expect(waits).toBeVisible();
  await expect(cannot).toHaveCount(0);
  await allow.click();
  await page.getByText("You can close this page.").waitFor();
  const answer = await app.answer();
  await app.keep(await app.redeem(answer.get("code")!));
  expect(app.tokens).toMatchObject({ expires_in: 3600, scope: "read submit" });

  // It works in what was chosen, as an agent.
  expect(await listed(app)).toEqual([expect.objectContaining({ code: engagements[0]!.code, myRole: "agent", acceptsSubmissions: true })]);
  const title = `Session cookie without Secure (e2e ${Date.now()})`;
  const submitted = await app.tool<{ findingId: string; state: string }>("submit_finding", { engagementId: engagements[0]!.id, title, severity: "low", description: "Seen over plain HTTP." });
  expect(submitted.state).toBe("triage");
  const finding = await prisma.finding.findUniqueOrThrow({ where: { id: submitted.findingId }, include: { createdBy: true } });
  expect(finding.createdBy).toMatchObject({ kind: "agent", name: `Claude Code, for ${p.name}`, ownerId: p.id });

  // A second visit asks everything again.
  await page.goto(app.authorizeUrl());
  await expect(allow).toBeDisabled();
  await page.getByRole("button", { name: "Don't allow" }).click();
  await page.getByText("You can close this page.").waitFor();
  expect((await app.answer()).get("error")).toBe("access_denied");

  await page.goto("/settings/account");
  const section = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Connected apps" }) });
  await expect(section.getByRole("listitem")).toHaveCount(1);
  await expect(section.getByRole("listitem")).toContainText("Read and submit");
  await expect(section.getByRole("link", { name: engagements[0]!.code })).toBeVisible();
  await expect(section.getByText(`claude mcp add --transport http flawtrail ${baseURL}/api/mcp`)).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await section.getByRole("button", { name: "End Claude Code" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End the connection" }).click();
  await expect(section.getByText("No app is connected.")).toBeVisible();
  expect(await app.status()).toBe(401);
  expect(await problem(await app.refresh())).toBe("invalid_grant");

  const agent = finding.createdById!;
  const events = await prisma.activityEvent.findMany({ where: { actorId: { in: [p.id, agent] }, action: { notIn: ["signed_in"] } }, orderBy: { createdAt: "asc" }, select: { action: true, tokenId: true, actorId: true } });
  expect(events.map((e) => e.action)).toEqual(["connected_app", "updated_team", "agent_submitted_finding", "refused_app", "disconnected_app"]);
  expect(events[2]).toMatchObject({ actorId: agent, tokenId: (await connectionOf(p)).id });
});

test("somebody who may not connect apps reads why, and who to ask", async ({ page }) => {
  const p = await newPerson();
  const app = await newClient("Some tool", "https://tool.example/callback");
  await page.goto(app.authorizeUrl());
  await typePassword(page, p);
  await expect(page.getByRole("heading", { level: 1, name: "You can't connect apps" })).toBeVisible();
  await expect(page.getByText(/^Ask .*Ingrid Solberg/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toHaveCount(0);
  expect(app.check((await page.getByRole("link", { name: "Back to the app" }).getAttribute("href"))!).get("error")).toBe("access_denied");
  await expectNoHorizontalOverflow(page);
  // Not by leaving out the page either.
  expect((await press(await signedIn(p), app.authorizeUrl())).status()).toBe(403);
  expect(await prisma.agentConnection.count({ where: { userId: p.id } })).toBe(0);
});

/** Somebody who plans engagements and is on none, as after a new installation. Takes along what they and their apps made. */
async function withPlanner(run: (p: Person) => Promise<void>, permissions = ["findings.write", "engagements.manage"]) {
  const role = await prisma.role.create({ data: { key: `e2e-${randomBytes(4).toString("hex")}`, name: "Plans their own", permissions } });
  const p = await newPerson({ role: role.key, nowhere: true });
  try {
    await letEverybody(true);
    await run(p);
  } finally {
    await prisma.engagement.deleteMany({ where: { members: { some: { userId: p.id } } } });
    await prisma.user.deleteMany({ where: { ownerId: p.id } });
    await prisma.user.deleteMany({ where: { id: p.id } });
    await prisma.role.delete({ where: { id: role.id } });
  }
}

test("a new installation: they let the app in to everything, and it makes the first engagement", async ({ page }) => {
  await withPlanner(async (p) => {
    const app = await newClient();
    await page.goto(app.authorizeUrl());
    await typePassword(page, p);
    // There is nothing to choose, so the other one is chosen.
    await expect(page.getByText("Every engagement you can write in, now and later.")).toBeVisible();
    await expect(page.getByText("It can make new engagements. You lead them")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByText("Read only", { exact: true }).click();
    await expect(page.getByText("It can make new engagements.")).toHaveCount(0);
    await page.getByText("Read and submit", { exact: true }).click();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await page.getByText("You can close this page.").waitFor();
    await app.keep(await app.redeem((await app.answer()).get("code")!));

    expect(await listed(app)).toEqual([]);
    const title = `Kelpie Pay (e2e ${Date.now()})`;
    const made = await app.tool<{ engagementId: string; code: string; lead: string; url: string }>("create_engagement", { title, type: "bug_bounty", customer: "own", scope: [{ kind: "domain", value: "*.kelpie.example" }, { kind: "domain", value: "status.kelpie.example", inScope: false }] });
    expect(made).toMatchObject({ lead: p.name, url: `${baseURL}/engagements/${made.engagementId}` });
    expect(made.code).toMatch(/^BB-/);
    expect(await listed(app)).toEqual([expect.objectContaining({ code: made.code, myRole: "agent", acceptsSubmissions: true })]);
    expect((await app.tool<{ state: string }>("submit_finding", { engagementId: made.engagementId, title: "Open redirect", description: "x" })).state).toBe("triage");

    // They find it, lead it, and see what the app put in the scope.
    await page.goto(made.url);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Scope" }) })).toContainText("*.kelpie.example");
    expect(await prisma.scopeItem.findMany({ where: { engagementId: made.engagementId, inScope: false }, select: { value: true } })).toEqual([{ value: "status.kelpie.example" }]);
    await page.goto("/settings/account");
    await expect(page.getByText("Reaches every engagement you can write in, 1 now")).toBeVisible();
  });
});

test("only what they choose: the first engagement is made in another tab, and they go on where they were", async ({ page }) => {
  await withPlanner(async (p) => {
    const title = `First programme (e2e ${Date.now()})`;
    const app = await newClient();
    await page.goto(app.authorizeUrl());
    await typePassword(page, p);
    await page.getByText("Only what I choose", { exact: true }).click();
    await expect(page.getByText("There is no engagement to choose yet. Make one, and come back to this page.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Allow", exact: true })).toBeDisabled();
    await expectNoHorizontalOverflow(page);

    const opened = page.waitForEvent("popup");
    await page.getByRole("link", { name: "New engagement" }).click();
    const other = await opened;
    const dialog = other.getByRole("dialog", { name: "New engagement" });
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByRole("button", { name: "Create engagement" }).click();
    await expect(other.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await other.close();

    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event("blur"))); // Playwright's pages always think they have the focus.
    await page.getByText(title).click();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await page.getByText("You can close this page.").waitFor();
    await app.keep(await app.redeem((await app.answer()).get("code")!));
    expect(await listed(app)).toEqual([expect.objectContaining({ acceptsSubmissions: true })]);
    // It reaches that one and makes no others.
    expect(await app.toolNames()).not.toContain("create_engagement");
    expect((await app.tool("create_engagement", { title: "Another", type: "api" })).error).toContain("choose All of Flawtrail");
  });
});

test("administrators let everybody in, see all apps and end one", async ({ page, playwright }) => {
  const admin = await apiAs(playwright, baseURL, "admin");
  contexts.push(admin);
  await page.context().addCookies((await admin.storageState()).cookies);
  await page.goto("/settings/agents");
  const everybody = page.getByRole("checkbox", { name: "Everybody who writes findings can connect an app" });
  await expect(everybody).not.toBeChecked();
  await page.getByText("Everybody who writes findings can connect an app").click();
  await expect(everybody).toBeChecked();
  await expect.poll(async () => (await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } })).connectApps).toBe(true);

  const { p, app } = await connected();
  await page.reload();
  const row = page.getByRole("list", { name: "Connected apps" }).getByRole("listitem").filter({ hasText: p.name });
  await expect(row).toContainText("Claude Code");
  await expectNoHorizontalOverflow(page);

  // Turning it off stops it, turning it on again starts it.
  await page.getByText("Everybody who writes findings can connect an app").click();
  await expect(row).toContainText("Stopped");
  expect(await app.status()).toBe(401);
  expect(await problem(await app.refresh())).toBe("invalid_grant");
  await page.getByText("Everybody who writes findings can connect an app").click();
  await expect(row).toContainText("Read and submit");
  expect(await app.status()).toBe(200);

  await row.getByRole("button", { name: "End Claude Code" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End the connection" }).click();
  await expect(row).toHaveCount(0);
  expect(await app.status()).toBe(401);
});

test("single sign-on comes back to the page as well", async ({ page }) => {
  await letEverybody(true);
  const p = await newPerson();
  const provider = await singleSignOn(p);
  try {
    const app = await newClient("Claude", "https://claude.ai/api/mcp/auth_callback");
    const url = app.authorizeUrl();
    await page.goto(url);
    await page.getByRole("link", { name: "Continue with Test sign-on" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Connect Claude?" })).toBeVisible();
    expect([...new URL(page.url()).searchParams]).toEqual([...new URL(url).searchParams]);
    await expect(page.getByText("claude.ai", { exact: true })).toBeVisible();

    // Where to go on is a path here, whatever the address says.
    await page.context().clearCookies();
    await page.goto(`/api/auth/oauth/oidc?next=${encodeURIComponent("https://evil.example/")}`);
    await expect(page).toHaveURL(new RegExp(`^${baseURL}/`));
    // When it goes wrong they can try again, and still end up there.
    await page.context().clearCookies();
    provider.refuse = true;
    await page.goto(`/api/auth/oauth/oidc?next=${encodeURIComponent("/findings")}`);
    await expect(page).toHaveURL(`${baseURL}/login?next=/findings`);
    await expect(page.getByText("Sign-in failed. Try again.")).toBeVisible();
    // Said once, and never because a link says so.
    await page.goto("/login?error=Call+this+number");
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByText("Sign-in failed. Try again.")).toBeHidden();
    await expect(page.getByText("Call this number")).toBeHidden();
  } finally {
    await provider.stop();
  }
});

test("a while after signing in, letting an app in takes the password too", async ({ page }) => {
  const p = await newPerson();
  await letEverybody(true);
  const app = await newClient();
  await page.goto(app.authorizeUrl());
  await typePassword(page, p);
  await expect(page.getByRole("heading", { level: 1, name: "Connect Claude Code?" })).toBeVisible();
  await expect(page.getByLabel("Your password")).toBeHidden();
  const allow = page.getByRole("button", { name: "Allow", exact: true });
  await page.getByText(engagements[0]!.title).click();
  // The page was left open, and somebody else sits down.
  await signedInAWhileAgo(p);
  await allow.click();
  await expect(page.getByText("Enter your password to confirm it's you.")).toBeVisible();
  await expect(allow).toBeDisabled();
  await page.getByLabel("Your password").fill("not-the-password");
  await allow.click();
  await expect(page.getByText("Your current password isn't right.")).toBeVisible();
  expect(await prisma.agentConnection.count({ where: { userId: p.id } })).toBe(0);
  await expectNoHorizontalOverflow(page);
  await page.getByLabel("Your password").fill(p.password);
  await allow.click();
  await expect.poll(() => prisma.agentConnection.count({ where: { userId: p.id } })).toBe(1);
});

test("without a password they sign in again, and come back to the same page", async ({ page }) => {
  const p = await newPerson();
  await letEverybody(true);
  const provider = await singleSignOn(p);
  try {
    const app = await newClient();
    await page.goto("/login");
    await page.getByRole("link", { name: "Test sign-on" }).click();
    await expect(page).toHaveURL(`${baseURL}/`);
    await prisma.user.update({ where: { id: p.id }, data: { passwordHash: null } });
    await signedInAWhileAgo(p);
    await page.goto(app.authorizeUrl());
    await expect(page.getByRole("button", { name: "Allow", exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Sign in again" }).click();
    await page.getByRole("link", { name: "Test sign-on" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Connect Claude Code?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Allow", exact: true })).toBeVisible();
  } finally {
    await provider.stop();
  }
});

test("another sign-in service can't sign in as somebody by using their number there", async ({ page }) => {
  const p = await newPerson();
  const first = await singleSignOn(p);
  try {
    await page.goto("/api/auth/oauth/oidc");
    await expect(page).toHaveURL(`${baseURL}/`);
  } finally {
    await first.stop();
  }
  await page.context().clearCookies();
  const second = await singleSignOn({ ...p, email: "somebody-else@e2e.example" });
  try {
    await page.goto("/api/auth/oauth/oidc");
    await expect(page.getByText("There's no account for you yet. Ask an administrator to invite you.")).toBeVisible();
    await expect(page).toHaveURL(`${baseURL}/login`);
  } finally {
    await second.stop();
  }
});

const signedInAWhileAgo = (p: Person) => prisma.userSession.updateMany({ where: { userId: p.id }, data: { authenticatedAt: new Date(Date.now() - 11 * 60_000) } });

/** A sign-in service that lets everybody in as one person. */
async function singleSignOn(p: Person) {
  const state = { refuse: false, nonce: "" };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const json = (o: object) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(o)));
    const at = `http://localhost:${(server.address() as AddressInfo).port}`;
    if (url.pathname.endsWith("/openid-configuration")) return json({ authorization_endpoint: `${at}/authorize`, token_endpoint: `${at}/token`, userinfo_endpoint: `${at}/userinfo` });
    if (url.pathname === "/token") return json({ access_token: "x", token_type: "Bearer" });
    if (url.pathname === "/userinfo") return json({ sub: p.id, email: p.email, email_verified: true, name: p.name });
    const back = new URL(url.searchParams.get("redirect_uri")!);
    back.searchParams.set("state", url.searchParams.get("state")!);
    back.searchParams.set(state.refuse ? "error" : "code", state.refuse ? "access_denied" : "abc");
    res.writeHead(302, { location: back.href }).end();
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const before = await prisma.authProvider.findUnique({ where: { id: "oidc" } });
  const data = { type: "oidc", label: "Test sign-on", enabled: true, clientId: "flawtrail", clientSecret: encryptSecret("secret"), issuer: `http://localhost:${(server.address() as AddressInfo).port}` };
  await prisma.authProvider.upsert({ where: { id: "oidc" }, update: data, create: { id: "oidc", ...data } });
  return Object.assign(state, {
    async stop() {
      server.close();
      if (before) await prisma.authProvider.update({ where: { id: "oidc" }, data: before });
      else await prisma.authProvider.delete({ where: { id: "oidc" } });
    },
  });
}

test.describe("what somebody could try", () => {
  test.skip(({ isMobile }) => isMobile, "nothing here depends on the screen");

  test("a code is worth nothing without the rest, and works once", async () => {
    await letEverybody(true);
    const p = await newPerson();
    const me = await signedIn(p);
    const app = await newClient();
    const other = await newClient("Another app", "https://other.example/cb");
    const code = await codeFor(me, app);

    const refused = async (change: Record<string, string>, error = "invalid_grant") => {
      const res = await app.redeem(code, change);
      expect(res.status(), JSON.stringify(change)).toBeGreaterThanOrEqual(400);
      expect(await problem(res), JSON.stringify(change)).toBe(error);
    };
    await refused({ code_verifier: "" });
    await refused({ code_verifier: randomBytes(32).toString("base64url") });
    await refused({ client_id: other.clientId });
    await refused({ client_id: `${app.clientId.slice(0, -2)}xx` }, "invalid_client");
    await refused({ redirect_uri: "http://localhost:1/callback" });
    await refused({ resource: "https://other.example/api/mcp" }, "invalid_target");
    await refused({ grant_type: "password" }, "unsupported_grant_type");
    // It is no token either.
    expect((await app.request({ method: "tools/list" }, code)).status()).toBe(401);
    expect(await problem(await app.refresh(code))).toBe("invalid_grant");

    // None of that used it up. Then it works once.
    await app.keep(await app.redeem(code));
    expect(await app.status()).toBe(200);
    expect(await problem(await app.redeem(code))).toBe("invalid_grant");
    expect(await app.status(), "used twice, so everything that came from it ended").toBe(401);
    expect(await connectionOf(p)).toMatchObject({ endedBy: "reuse" });
    const reported = await prisma.activityEvent.findFirstOrThrow({ where: { action: "app_token_reused", entityId: (await connectionOf(p)).id } });
    expect(reported.metadata).toMatchObject({ token: "sign-in code" });

    // And only for a minute.
    const late = await codeFor(me, app);
    await prisma.agentConnectionToken.updateMany({ where: { connectionId: (await connectionOf(p)).id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await problem(await app.redeem(late))).toBe("invalid_grant");

    // Two at the same moment: one gets tokens at most, and they are ended at once.
    const race = await codeFor(me, app);
    const both = await Promise.all([app.redeem(race), app.redeem(race)]);
    expect(both.filter((r) => r.status() === 200).length).toBeLessThanOrEqual(1);
    expect((await connectionOf(p)).endedBy).toBe("reuse");
  });

  test("a refresh token works once, and one that comes back ends the connection", async () => {
    const { p, app } = await connected();
    const first = app.tokens!;
    const other = await newClient("Another app", "https://other.example/cb");
    expect(await problem(await app.refresh(first.refresh_token, { client_id: other.clientId }))).toBe("invalid_grant");
    expect(await problem(await app.refresh(first.access_token))).toBe("invalid_grant");
    expect((await app.request({ method: "tools/list" }, first.refresh_token)).status()).toBe(401);

    await app.keep(await app.refresh());
    expect(app.tokens!.refresh_token).not.toBe(first.refresh_token);
    expect(await app.status()).toBe(200);
    expect(await problem(await app.refresh(first.refresh_token))).toBe("invalid_grant");
    expect(await app.status()).toBe(401);
    expect(await problem(await app.refresh())).toBe("invalid_grant");
    expect(await connectionOf(p)).toMatchObject({ endedBy: "reuse" });

    // Nothing in the database gives any of them away.
    const again = await connected(undefined, p);
    const rows = JSON.stringify([await prisma.agentConnection.findMany({ include: { tokens: true } })]);
    for (const t of [again.app.tokens!.access_token, again.app.tokens!.refresh_token]) expect(rows).not.toContain(t.slice(4));
  });

  test("its token opens /api/mcp and nothing else", async () => {
    const { app } = await connected();
    const http = await newContext({ extraHTTPHeaders: { authorization: `Bearer ${app.tokens!.access_token}` } });
    for (const path of ["/api/v1/me", "/api/v1/engagements", "/api/findings", "/api/auth/me", "/api/account", "/api/agents", `/api/engagements/${engagements[0]!.id}`]) {
      const res = await http.get(path);
      const nobody = path === "/api/auth/me" && !((await res.json()) as { user: unknown }).user;
      expect(nobody || res.status() === 401, path).toBe(true);
    }
    expect((await http.post("/api/v1/inbox", { data: { title: "x" } })).status()).toBeGreaterThanOrEqual(400);
    // Nor does it allow another app.
    const search = new URL(app.authorizeUrl()).search;
    expect((await http.post("/api/oauth/authorize", { data: choice({ request: search }), headers: { origin: baseURL } })).status()).toBe(401);
  });

  test("it reaches what the person can still write in, and loses it when they do", async () => {
    const both = engagements.slice(0, 2).map((e) => e.id);
    const { p, app } = await connected(choice({ engagementIds: both }));
    const codes = async () => (await listed(app)).map((e) => e.code).sort();
    const [one, two, three] = engagements as [(typeof engagements)[0], (typeof engagements)[0], (typeof engagements)[0]];
    expect(await codes()).toEqual([one.code, two.code]);

    // Only what was chosen, also when its agent is on another team.
    const agentId = (await connectionOf(p)).agentId;
    await prisma.engagementMember.create({ data: { engagementId: three.id, userId: agentId, role: "agent" } });
    await prisma.engagementMember.create({ data: { engagementId: three.id, userId: p.id, role: "tester" } });
    expect(await codes()).toEqual([one.code, two.code]);
    expect((await app.tool("get_engagement", { engagementId: three.id })).error).toContain("doesn't exist");

    // They leave one, and only look on in the other.
    await prisma.engagementMember.delete({ where: { engagementId_userId: { engagementId: one.id, userId: p.id } } });
    expect(await codes()).toEqual([two.code]);
    for (const [tool, args] of [["get_engagement", {}], ["list_findings", {}], ["submit_finding", { title: "Not here any more", description: "x" }], ["log_note", { body: "x" }], ["import_scan", { fileName: "a.xml", content: "<x/>" }]] as const) {
      expect((await app.tool(tool, { engagementId: one.id, ...args })).error, tool).toContain("doesn't exist");
    }
    expect(await prisma.finding.count({ where: { createdById: agentId } })).toBe(0);
    await prisma.engagementMember.update({ where: { engagementId_userId: { engagementId: two.id, userId: p.id } }, data: { role: "observer" } });
    expect(await codes()).toEqual([]);

    // The team can also take only the agent off.
    await prisma.engagementMember.update({ where: { engagementId_userId: { engagementId: two.id, userId: p.id } }, data: { role: "tester" } });
    expect(await codes()).toEqual([two.code]);
    await prisma.engagementMember.delete({ where: { engagementId_userId: { engagementId: two.id, userId: agentId } } });
    expect(await codes()).toEqual([]);
  });

  test("everywhere is where the person can write, now and later, and no further", async () => {
    const { p, me, app } = await connected(everywhere());
    const codes = async () => (await listed(app)).map((e) => e.code).sort();
    const [one, two, three] = engagements as [(typeof engagements)[0], (typeof engagements)[0], (typeof engagements)[0]];
    expect(await codes()).toEqual([one.code, two.code]);
    // Pentesters see all engagements. Their app sees those they write in.
    expect((await app.tool("get_engagement", { engagementId: three.id })).error).toContain("doesn't exist");
    expect((await app.tool("submit_finding", { engagementId: three.id, title: "Not mine", description: "x" })).error).toContain("doesn't exist");
    await prisma.engagementMember.create({ data: { engagementId: three.id, userId: p.id, role: "tester" } });
    expect(await codes()).toEqual([one.code, two.code, three.code]);

    // It is on no team until it does something there. Then the others see it, once.
    const agentId = (await connectionOf(p)).agentId;
    const teams = () => prisma.engagementMember.count({ where: { userId: agentId } });
    await app.tool("get_engagement", { engagementId: three.id });
    expect(await teams()).toBe(0);
    for (const body of ["First", "Second"]) expect((await app.tool("log_note", { engagementId: three.id, body })).error).toBeUndefined();
    expect(await teams()).toBe(1);
    expect(await prisma.activityEvent.count({ where: { actorId: agentId, action: "updated_team", engagementId: three.id } })).toBe(1);

    // Kept away from AI, only looking on, and gone.
    await prisma.engagement.update({ where: { id: three.id }, data: { aiExcluded: true } });
    try {
      expect(await codes()).toEqual([one.code, two.code]);
    } finally {
      await prisma.engagement.update({ where: { id: three.id }, data: { aiExcluded: false } });
    }
    await prisma.engagementMember.update({ where: { engagementId_userId: { engagementId: three.id, userId: p.id } }, data: { role: "observer" } });
    expect(await codes()).toEqual([one.code, two.code]);
    await prisma.engagementMember.deleteMany({ where: { userId: p.id } });
    expect(await codes()).toEqual([]);

    // A pentester plans no engagements, so neither does their app.
    expect(await app.toolNames()).not.toContain("create_engagement");
    expect((await app.tool("create_engagement", { title: "Mine", type: "api" })).error).toContain("may not make engagements");
    // Nothing chosen is never everything.
    expect((await press(me, app.authorizeUrl(), choice({ engagementIds: [] }))).status()).toBe(400);
    expect((await press(me, app.authorizeUrl(), { answer: "allow", scope: "write", days: 90 })).status()).toBe(400);
  });

  test("it makes engagements for somebody who plans them, and stops when they no longer may", async () => {
    await withPlanner(async (p) => {
      const { app } = await connected(everywhere(), p);
      expect(await app.toolNames()).toContain("create_engagement");
      const title = `Mossgate (e2e ${Date.now()})`;
      const make = (change: object = {}) => app.tool<{ engagementId: string; code: string }>("create_engagement", { title, type: "web_app", ...change });
      // Customers exist in the example data, so it has to say.
      expect((await make()).error).toContain("say who it is for");
      expect((await make({ customer: "Nobody of that name" })).error).toContain("none is called");
      expect((await make({ customer: "own", startDate: "2027-02-10", endDate: "2027-02-01" })).error).toContain("ends before it starts");
      expect((await make({ customer: "own", type: "party" })).error).toBeTruthy();

      // Ten at once get ten codes, and the same one twice is made once.
      const many = await Promise.all(Array.from({ length: 10 }, (_, i) => make({ customer: "own", title: `${title} ${i}` })));
      expect(new Set(many.map((m) => m.code)).size, JSON.stringify(many.map((m) => (m as { error?: string }).error))).toBe(10);
      const twice = await Promise.all([make({ customer: "own" }), make({ customer: "OWN", title: title.toUpperCase() })]);
      expect(twice.filter((r) => r.engagementId)).toHaveLength(1);
      expect(twice.find((r) => r.error)!.error).toContain("There is one already");

      const made = await prisma.engagement.findUniqueOrThrow({ where: { id: twice.find((r) => r.engagementId)!.engagementId }, include: { members: true, scope: true, sections: true } });
      const agentId = (await connectionOf(p)).agentId;
      expect(made).toMatchObject({ status: "planned", customerId: null, createdById: agentId, scope: [] });
      expect(made.sections.length).toBeGreaterThan(0);
      expect(made.members.map((m) => [m.userId, m.role]).sort()).toEqual([[p.id, "lead"], [agentId, "agent"]].sort());

      // A classification that is kept away from AI: it doesn't pick another.
      const { aiBlockedLabels } = await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } });
      await prisma.orgSettings.update({ where: { id: "org" }, data: { aiBlockedLabels: [...aiBlockedLabels, made.label] } });
      try {
        expect((await make({ customer: "own", title: `${title} secret` })).error).toContain("kept away from AI");
      } finally {
        await prisma.orgSettings.update({ where: { id: "org" }, data: { aiBlockedLabels } });
      }

      // One that may only read neither sees nor uses it.
      const reader = (await connected(everywhere({ scope: "read" }), p)).app;
      expect((await listed(reader)).length).toBe(11);
      expect(await reader.toolNames()).not.toContain("create_engagement");
      expect((await reader.tool("create_engagement", { title: "No", type: "api", customer: "own" })).error).toContain("read-only");

      const { roleId } = await prisma.user.findUniqueOrThrow({ where: { id: p.id } });
      await prisma.role.update({ where: { id: roleId }, data: { permissions: ["findings.write"] } });
      expect((await make({ customer: "own", title: `${title} late` })).error).toContain("may not make engagements");
    });
  });

  test("what is kept away from AI is kept away from it", async () => {
    // An engagement of its own: other tests use the ones of the example data.
    const kept = await prisma.engagement.create({ data: { code: `AI-${randomBytes(3).toString("hex")}`, title: "Kept away", type: "web_app", status: "active", label: "internal" } });
    const { aiBlockedLabels } = await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } });
    try {
      const p = await newPerson();
      await prisma.engagementMember.create({ data: { engagementId: kept.id, userId: p.id, role: "tester" } });
      const { me, app } = await connected(choice({ engagementIds: [kept.id] }), p);
      const offered = async () => ((await (await me.get(`/api/oauth/authorize${new URL(app.authorizeUrl()).search}`)).json()) as { engagements: { id: string }[] }).engagements.some((e) => e.id === kept.id);
      const toldWhy = async () => ((await (await me.get(`/api/oauth/authorize${new URL(app.authorizeUrl()).search}`)).json()) as { keptAway: string[] }).keptAway;
      const reaches = async (yes: boolean) => {
        expect((await listed(app)).map((e) => e.code)).toEqual(yes ? [kept.code] : []);
        expect(!(await app.tool("get_engagement", { engagementId: kept.id })).error).toBe(yes);
        expect(await offered()).toBe(yes);
        expect(await toldWhy()).toEqual(yes ? [] : [kept.code]);
        expect((await press(me, app.authorizeUrl(), choice({ engagementIds: [kept.id] }))).status()).toBe(yes ? 200 : 409);
      };
      await reaches(true);
      await prisma.engagement.update({ where: { id: kept.id }, data: { aiExcluded: true } });
      await reaches(false);
      await prisma.engagement.update({ where: { id: kept.id }, data: { aiExcluded: false, label: "e2e-secret" } });
      await reaches(true);
      await prisma.orgSettings.update({ where: { id: "org" }, data: { aiBlockedLabels: [...aiBlockedLabels, "e2e-secret"] } });
      await reaches(false);
    } finally {
      await prisma.orgSettings.update({ where: { id: "org" }, data: { aiBlockedLabels } });
      await prisma.engagement.delete({ where: { id: kept.id } });
    }
  });

  test("it stops with the person, their role, the setting, the agent and the time", async () => {
    const { p, app } = await connected();
    const viewer = await prisma.role.findUniqueOrThrow({ where: { key: "viewer" } });
    const { roleId } = await prisma.user.findUniqueOrThrow({ where: { id: p.id } });
    const { id, agentId } = await connectionOf(p);
    const both = async (n: number) => {
      expect(await app.status()).toBe(n);
      // Refused without being used up, or it couldn't start again.
      if (n === 401) expect(await problem(await app.refresh())).toBe("invalid_grant");
    };
    await both(200);
    for (const [off, on] of [
      [() => prisma.user.update({ where: { id: p.id }, data: { isActive: false } }), () => prisma.user.update({ where: { id: p.id }, data: { isActive: true } })],
      [() => prisma.user.update({ where: { id: p.id }, data: { roleId: viewer.id } }), () => prisma.user.update({ where: { id: p.id }, data: { roleId } })],
      [() => letEverybody(false), () => letEverybody(true)],
      [() => prisma.user.update({ where: { id: agentId }, data: { isActive: false } }), () => prisma.user.update({ where: { id: agentId }, data: { isActive: true } })],
    ] as const) {
      await off();
      await both(401);
      await on();
      await both(200);
    }
    await prisma.agentConnection.update({ where: { id }, data: { expiresAt: new Date(Date.now() + 5 * 60_000) } });
    expect((await app.keep(await app.refresh())).expires_in, "not longer than the connection").toBeLessThanOrEqual(300);
    await prisma.agentConnection.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await both(401);
    await prisma.agentConnection.update({ where: { id }, data: { expiresAt: null } });
    await prisma.agentConnectionToken.updateMany({ where: { connectionId: id, kind: "access" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await app.status()).toBe(401);
    await app.keep(await app.refresh());
    expect(await app.status()).toBe(200);
  });

  test("it ends when the password changes, and when somebody signs them out everywhere", async ({ playwright }) => {
    const admin = await apiAs(playwright, baseURL, "admin");
    contexts.push(admin);
    const next = randomBytes(18).toString("base64url");
    for (const end of [
      (me: APIRequestContext, p: Person) => me.post("/api/account/password", { data: { current: p.password, next } }),
      (_: APIRequestContext, p: Person) => admin.delete(`/api/users/${p.id}/sessions`),
      (_: APIRequestContext, p: Person) => admin.patch(`/api/users/${p.id}`, { data: { password: next } }),
    ]) {
      const { p, me, app } = await connected();
      expect(await app.status()).toBe(200);
      const res = await end(me, p);
      expect(res.status(), await res.text()).toBe(200);
      expect(await app.status()).toBe(401);
      expect(await problem(await app.refresh())).toBe("invalid_grant");
    }
  });

  test("nobody gets in with a session that is older than ten minutes, only", async () => {
    await letEverybody(true);
    const p = await newPerson();
    const me = await signedIn(p);
    const app = await newClient();
    await signedInAWhileAgo(p);
    const res = await press(me, app.authorizeUrl());
    expect(res.status()).toBe(403);
    expect(((await res.json()) as { data: object }).data).toMatchObject({ needs: "password" });
    expect((await press(me, app.authorizeUrl(), choice({ password: "wrong" }))).status()).toBe(400);
    expect((await press(me, app.authorizeUrl(), choice({ password: p.password }))).status()).toBe(200);
  });

  test("a screenshot, a PDF and a scan go in with the command it is given", async () => {
    const { p, app } = await connected();
    const engagementId = engagements[0]!.id;
    const folder = await mkdtemp(join(tmpdir(), "flawtrail-files-"));
    try {
      const { command } = await app.tool<{ command: string }>("get_upload_address");
      const picture = await run<Sent>(command, folder, "shot of it.png", PNG);
      expect(picture).toMatchObject({ kind: "image", width: 1, height: 1 });
      const title = `Files from an app ${Date.now()}`;
      const { findingId } = await app.tool<{ findingId: string }>("submit_finding", { engagementId, title, description: "x", evidence: [{ kind: "image", fileId: picture.fileId, caption: "What they see" }] });
      // The same command again, for something else.
      const pdf = await run<Sent>(command, folder, "answer.pdf", PDF);
      expect(pdf.kind).toBe("file");
      expect(await app.tool("add_evidence", { findingId, evidence: [{ kind: "file", fileId: pdf.fileId, fileName: "answer.pdf", caption: "Their answer", body: "Page 1" }] })).toMatchObject({ addedEvidence: 1 });

      const kept = await prisma.evidence.findMany({ where: { findingId }, orderBy: { order: "asc" }, include: { asset: { select: { mime: true, originalName: true, createdById: true } } } });
      const { agentId } = await connectionOf(p);
      expect(kept.map((e) => [e.kind, e.caption, e.body, e.asset])).toEqual([
        ["image", "What they see", "", { mime: "image/png", originalName: "", createdById: agentId }],
        ["file", "Their answer", "Page 1", { mime: "application/pdf", originalName: "answer.pdf", createdById: agentId }],
      ]);

      const scan = await app.tool<{ command: string }>("import_scan", { engagementId, fileName: "scan.jsonl", tool: "nuclei" });
      const issue = { "template-id": `e2e-${Date.now()}`, info: { name: "Directory listing", severity: "low" }, host: "https://files.kelpie.example", "matched-at": "https://files.kelpie.example/a/", type: "http" };
      expect(await run(scan.command, folder, "scan.jsonl", Buffer.from(JSON.stringify(issue)))).toMatchObject({ tool: "nuclei", created: 1 });
      expect(await prisma.finding.count({ where: { engagementId, createdById: agentId, title: "Directory listing", state: "triage" } })).toBe(1);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("the way in for files opens for the app it was given to, and for files only", async () => {
    const { me, app } = await connected();
    const other = await connected();
    const { address, header } = await app.tool<{ address: string; header: string }>("get_upload_address");
    const pass = header.slice("Authorization: Bearer ".length);
    const nobody = await newContext();
    const send = (data: Buffer, bearer: string | null = pass) => nobody.put(address, { data, headers: { "content-type": "application/octet-stream", ...(bearer && { authorization: `Bearer ${bearer}` }) } });

    const [payload, until, signature] = pass.split(".") as [string, string, string];
    const theirs = JSON.parse(Buffer.from(payload, "base64url").toString().slice("agent-upload:".length)) as { tokenId: string };
    const forged = Buffer.from(`agent-upload:${JSON.stringify({ tokenId: `${theirs.tokenId}x` })}`).toString("base64url");
    for (const bad of [null, "x", app.tokens!.access_token, `${forged}.${until}.${signature}`, `${payload}.${Number(until) + 60_000}.${signature}`]) expect((await send(PNG, bad)).status(), String(bad)).toBe(401);
    // What it was given is no key to anything else.
    const holder = await newContext({ extraHTTPHeaders: { authorization: `Bearer ${pass}` } });
    for (const path of ["/api/v1/me", "/api/findings", `/api/engagements/${engagements[0]!.id}`]) expect((await holder.get(path)).status(), path).toBe(401);
    expect(await app.status()).toBe(200);
    expect((await holder.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).status()).toBe(401);

    expect((await send(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"))).status()).toBe(415);
    expect((await send(Buffer.from("MZ\x90\x00 a program"))).status()).toBe(415);
    expect((await send(Buffer.alloc(0))).status()).toBe(400);
    expect((await send(Buffer.alloc(26 * 1024 * 1024))).status()).toBe(413);

    // A file is for whoever sent it, until it is on a finding.
    const sent = (await (await send(PNG)).json()) as Sent;
    const evidence = [{ kind: "image", fileId: sent.fileId }];
    expect((await other.app.tool("submit_finding", { engagementId: engagements[0]!.id, title: "Somebody else's picture", description: "x", evidence })).error).toContain("Upload the file as evidence first");
    expect([403, 404]).toContain((await other.me.get(`/api/assets/${sent.fileId}`)).status());
    expect(await app.tool("submit_finding", { engagementId: engagements[0]!.id, title: "Its own picture", description: "x", evidence })).toMatchObject({ addedEvidence: 1 });

    // Read only sends nothing, and it ends with the connection.
    const reader = await connected(choice({ scope: "read" }));
    expect((await reader.app.tool("get_upload_address")).error).toContain("read-only");
    expect((await reader.app.tool("import_scan", { engagementId: engagements[0]!.id, fileName: "a.xml" })).error).toContain("read-only");
    expect((await me.delete(`/api/account/connections/${theirs.tokenId}`)).ok()).toBe(true);
    expect((await send(PNG)).status()).toBe(401);
  });

  test("read only is read only, whoever asks for more", async () => {
    await letEverybody(true);
    const p = await newPerson();
    const me = await signedIn(p);
    const app = await newClient();
    // The app asked for reading, and the request to allow was changed on the way.
    const url = app.authorizeUrl({ scope: "read" });
    const res = await press(me, url, choice({ scope: "write" }));
    await app.keep(await app.redeem(app.check(((await res.json()) as { to: string }).to).get("code")!));
    expect(app.tokens!.scope).toBe("read");
    expect(await listed(app)).toHaveLength(1);
    for (const [tool, args] of [["submit_finding", { title: "No", description: "x" }], ["log_note", { body: "x" }], ["report_to_inbox", { title: "No", description: "x" }]] as const) {
      expect((await app.tool(tool, { engagementId: engagements[0]!.id, ...args })).error, tool).toContain("read-only");
    }
  });

  test("only our own page can allow, and only for what the person has", async () => {
    await letEverybody(true);
    const p = await newPerson();
    const me = await signedIn(p);
    const app = await newClient();
    const url = app.authorizeUrl();
    const { cookies } = await me.storageState();
    const from = async (headers: Record<string, string>) => (await (await newContext({ storageState: { cookies, origins: [] }, extraHTTPHeaders: headers })).post("/api/oauth/authorize", { data: choice({ request: new URL(url).search }) })).status();
    expect(await from({ origin: "https://evil.example" })).toBe(403);
    expect(await from({ origin: "null" })).toBe(403);
    expect(await from({ origin: baseURL, "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await from({}), "a browser always says where a form is from").toBe(403);
    expect((await me.get(`/api/oauth/authorize${new URL(url).search}&answer=allow`)).status()).toBe(200);
    expect((await (await newContext({ extraHTTPHeaders: { origin: baseURL } })).post("/api/oauth/authorize", { data: choice({ request: new URL(url).search }) })).status()).toBe(401);

    expect((await press(me, url, choice({ engagementIds: [engagements[2]!.id] }))).status(), "an engagement they aren't on").toBe(409);
    expect((await press(me, url, choice({ engagementIds: [engagements[0]!.id, "nothing"] }))).status()).toBe(409);
    expect((await press(me, url, choice({ engagementIds: [] }))).status()).toBe(400);
    expect((await press(me, url, choice({ days: 9999 }))).status()).toBe(400);
    expect(await prisma.agentConnection.count({ where: { userId: p.id } })).toBe(0);

    const page = await me.get(url);
    expect(page.headers()["x-frame-options"]).toBe("DENY");
    expect(page.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect((await me.get("/OAuth/Authorize")).headers()["x-frame-options"], "the router takes it for the same page").toBe("DENY");

    // Nobody else ends it, and an agent of a connection gets no tokens that would outlive it.
    await app.keep(await app.redeem(await codeFor(me, app)));
    const c = await connectionOf(p);
    const stranger = await signedIn(await newPerson());
    expect((await stranger.delete(`/api/account/connections/${c.id}`)).status()).toBe(404);
    expect((await stranger.delete(`/api/agents/connections/${c.id}`)).status()).toBe(403);
    expect((await stranger.patch("/api/agents/connections", { data: { everybody: true } })).status()).toBe(403);
    expect(((await (await stranger.get("/api/account/connections")).json()) as { items: unknown[] }).items).toEqual([]);
    const lead = await signedIn(await newPerson({ role: "security_lead" }));
    expect((await lead.post(`/api/agents/${c.agentId}/tokens`, { data: { name: "x" } })).status()).toBe(409);
    expect(await app.status()).toBe(200);
  });

  test("a request that isn't right goes nowhere by itself", async ({ page }) => {
    await letEverybody(true);
    const p = await newPerson();
    const app = await newClient();
    const other = await newClient("Another app", "https://other.example/cb");
    await page.goto(app.authorizeUrl());
    await typePassword(page, p);
    await page.getByRole("heading", { level: 1, name: "Connect Claude Code?" }).waitFor();

    const wrong = async (change: Record<string, string | null>, says: RegExp, back: string | null) => {
      const url = app.authorizeUrl(change);
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1, name: "This app can't connect" })).toBeVisible();
      await expect(page.getByRole("alert")).toContainText(says);
      expect(new URL(page.url()).origin).toBe(baseURL);
      const link = page.getByRole("link", { name: /^Back to/ });
      if (back) expect(app.check((await link.getAttribute("href"))!).get("error")).toBe(back);
      else await expect(link).toHaveCount(0);
    };
    await wrong({ client_id: "made-up" }, /isn't registered/, null);
    await wrong({ redirect_uri: "https://evil.example/cb" }, /another address/, null);
    await wrong({ client_id: other.clientId }, /another address/, null);
    await wrong({ code_challenge: null }, /PKCE/, "invalid_request");
    await wrong({ code_challenge_method: "plain" }, /PKCE/, "invalid_request");
    await wrong({ resource: null }, /didn't say/, "invalid_target");
    await wrong({ resource: "https://evil.example/mcp" }, /didn't say/, "invalid_target");
    await wrong({ response_type: "token" }, /other than a code/, "unsupported_response_type");
  });

  test("an app signs out, and browsers may talk to what is meant for them", async () => {
    const { p, app } = await connected();
    const other = await newClient("Another app", "https://other.example/cb");
    expect((await other.revoke(app.tokens!.refresh_token)).status()).toBe(200);
    expect(await app.status(), "not by another app").toBe(200);
    expect((await app.revoke("mcr_nothing")).status()).toBe(200);
    expect((await app.revoke(app.tokens!.access_token)).status()).toBe(200);
    expect(await app.status()).toBe(401);
    expect(await connectionOf(p)).toMatchObject({ endedBy: "app" });

    const site = await newContext({ extraHTTPHeaders: { origin: "https://inspector.example", "sec-fetch-site": "cross-site" } });
    for (const path of ["/api/mcp", "/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke", "/.well-known/oauth-authorization-server"]) {
      const asked = await site.fetch(path, { method: "OPTIONS", headers: { "access-control-request-method": "POST" } });
      expect(asked.status(), path).toBe(204);
      expect(asked.headers()["access-control-allow-origin"], path).toBe("*");
      expect(asked.headers()["access-control-allow-credentials"], path).toBeUndefined();
    }
    const refused = await site.post("/api/mcp", { data: {} });
    expect(refused.status()).toBe(401);
    expect(refused.headers()["access-control-expose-headers"]).toBe("WWW-Authenticate");
    for (const path of ["/api/oauth/authorize", "/api/findings", "/api/auth/login"]) {
      expect((await site.fetch(path, { method: "OPTIONS" })).headers()["access-control-allow-origin"], path).toBeUndefined();
      expect((await site.post(path, { data: {} })).status(), path).toBe(403);
    }
    expect((await site.post("/api/oauth/register", { data: { client_name: "x".repeat(70_000) } })).status()).toBe(413);
  });
});
