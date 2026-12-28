import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { hashPassword, prisma } from "@flawtrail/db";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { McpClient } from "./mcp-client";

// Signing in to the REST API from a tool, such as Burp or a command line, and
// writing in one's own name with it. What an app over MCP does is in
// connected-apps.spec.ts.
test.use({ storageState: { cookies: [], origins: [] } });

const mark = randomBytes(3).toString("hex");
let baseURL: string;
let person: { id: string; name: string; email: string; password: string };
let work: { id: string; code: string; title: string };
let kept: { id: string; code: string; title: string };
const clients: McpClient[] = [];
const contexts: APIRequestContext[] = [];
let newContext: (o?: object) => Promise<APIRequestContext>;

test.beforeEach(async ({ playwright, baseURL: url }) => {
  seedAdmin(); // loads .env, so the database address is known
  baseURL = url!;
  newContext = async (o = {}) => {
    const c = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, ...o });
    contexts.push(c);
    return c;
  };
  await prisma.orgSettings.update({ where: { id: "org" }, data: { connectApps: true } });
  const password = randomBytes(18).toString("base64url");
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "pentester" } });
  const u = await prisma.user.create({ data: { email: `rest-${randomBytes(6).toString("hex")}@e2e.example`, name: "Robin Rest", roleId: role.id, passwordHash: await hashPassword(password) } });
  person = { id: u.id, name: u.name, email: u.email, password };
  const make = (code: string, title: string, data: object = {}) =>
    prisma.engagement.create({ data: { code: `${code}-${randomBytes(3).toString("hex")}`, title: `${title} ${mark}`, type: "web_app", status: "active", label: "internal", members: { create: { userId: u.id, role: "tester" } }, ...data }, select: { id: true, code: true, title: true } });
  work = await make("RST", "Webshop");
  kept = await make("RSK", "Payroll", { aiExcluded: true });
});
test.afterEach(async () => {
  for (const c of clients.splice(0)) c.stop();
  for (const c of contexts.splice(0)) await c.dispose();
  const ids = [person.id, ...(await prisma.user.findMany({ where: { ownerId: person.id }, select: { id: true } })).map((u) => u.id)];
  await prisma.engagement.deleteMany({ where: { id: { in: [work.id, kept.id] } } });
  await prisma.activityEvent.deleteMany({ where: { actorId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.orgSettings.update({ where: { id: "org" }, data: { connectApps: false } });
});

async function newTool(name = "Burp Suite", at = "/api/v1"): Promise<McpClient> {
  const c = await McpClient.start(await newContext(), `${baseURL}${at}`, name);
  clients.push(c);
  return c;
}
/** Somebody with a tool that is connected, without a browser. */
async function connected(scope: string, choice: object = {}, at?: string) {
  const me = await newContext({ extraHTTPHeaders: { origin: baseURL } });
  expect((await me.post("/api/auth/login", { data: { email: person.email, password: person.password } })).status()).toBe(200);
  const tool = await newTool(undefined, at);
  const res = await me.post("/api/oauth/authorize", { data: { answer: "allow", engagementIds: [work.id], scope: "write", days: 90, ...choice, request: new URL(tool.authorizeUrl({ scope })).search } });
  expect(res.status(), await res.text()).toBe(200);
  await tool.keep(await tool.redeem(tool.check(((await res.json()) as { to: string }).to).get("code")!));
  return { me, tool };
}
const read = async <T>(res: APIResponse, status = 200): Promise<T> => {
  expect(res.status(), await res.text()).toBe(status);
  return (await res.json()) as T;
};
const findingIn = (state: string, data: object = {}) => prisma.finding.create({ data: { engagementId: work.id, title: `A ${state} one ${mark}`, severity: "low", state, source: "manual", fingerprint: `${state}-${mark}`, createdById: person.id, ...data } });
const PROOF = { evidence: [{ kind: "http", caption: "The order of somebody else", request: "GET /api/orders/7 HTTP/1.1", response: "HTTP/1.1 200 OK" }] };

test("sign in from a tool, choose to write in your own name, and what it sends is yours", async ({ page }) => {
  const tool = await newTool();
  await page.goto(tool.authorizeUrl({ scope: "read submit direct" }));
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Connect Burp Suite?" })).toBeVisible();

  // Off until they choose it. Then it also reaches what is kept away from AI, and says so.
  const mine = page.getByRole("checkbox", { name: "Write in my name" });
  await expect(mine).not.toBeChecked();
  await expect(page.getByText("What it submits waits in triage")).toBeVisible();
  await expect(page.getByText("Leave this off for an AI agent.")).toBeVisible();
  await expect(page.getByText(`AI is turned off for ${kept.code}, by the lead or by classification.`)).toBeVisible();
  await expect(page.getByText(kept.title)).toHaveCount(0);
  await page.getByText("Write in my name", { exact: true }).click();
  await expect(page.getByText("What it submits has your name on it.")).toBeVisible();
  await expect(page.getByText("What it submits waits in triage")).toHaveCount(0);
  await expect(page.getByText("Only allow that if the app doesn't send data to an AI.")).toBeVisible();
  await expect(page.getByText(kept.title)).toBeVisible();
  // It is part of submitting: one that only reads has nothing to put a name on.
  await page.getByText("Read-only", { exact: true }).click();
  await expect(mine).toHaveCount(0);
  await expect(page.getByText(kept.title)).toHaveCount(0);
  await page.getByText("Read and submit", { exact: true }).click();
  await expect(mine).toBeChecked();
  await expectNoHorizontalOverflow(page);
  await page.getByText(work.title).click();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByText("You can close this page.").waitFor();
  await tool.keep(await tool.redeem((await tool.answer()).get("code")!));
  expect(tool.tokens!.scope).toBe("read submit direct");
  expect(await read(await tool.call("GET", "/me"))).toMatchObject({ kind: "agent", connection: { app: "Burp Suite", person: { id: person.id, name: person.name }, everywhere: false, direct: true } });

  const title = `Orders of others ${mark}`;
  const sent = await read<{ findingId: string }>(await tool.call("POST", `/engagements/${work.id}/findings`, { title, severity: "high", affected: ["GET /api/orders/{id}"], description: "It checks:\n\n- who you are\n- not whose order it is", ...PROOF }), 201);
  expect(sent).toMatchObject({ state: "draft", ref: "F-01", merged: false });
  expect(await prisma.finding.findUniqueOrThrow({ where: { id: sent.findingId } })).toMatchObject({ createdById: person.id, assigneeId: person.id, source: "manual" });
  expect(await read(await tool.call("GET", `/findings/${sent.findingId}`))).toMatchObject({
    engagementId: work.id,
    title,
    state: "draft",
    affected: ["GET /api/orders/{id}"],
    description: "It checks:\n\n- who you are\n- not whose order it is",
    evidence: [{ kind: "http", caption: "The order of somebody else" }],
    createdBy: { name: person.name, kind: "human" },
  });

  await page.goto(`/engagements/${work.id}/findings/${sent.findingId}`);
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByText("with Burp Suite").first()).toBeVisible();
  await page.goto("/settings/account");
  const row = page.getByRole("list", { name: "Connected apps" }).getByRole("listitem");
  await expect(row).toContainText("Writes in your name");
  await expect(row).toContainText("over the REST API");
  await expectNoHorizontalOverflow(page);
  await row.getByRole("button", { name: "Disconnect Burp Suite" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByText("No apps are connected.")).toBeVisible();
  expect((await tool.call("GET", "/me")).status()).toBe(401);
  const events = await prisma.activityEvent.findMany({ where: { findingId: sent.findingId }, select: { action: true, actorId: true, tokenId: true } });
  expect(events).toEqual([{ action: "created_finding", actorId: person.id, tokenId: expect.any(String) }]);
});

test("a tool that didn't ask isn't offered it, and one that wasn't given it submits for triage", async ({ page }) => {
  const { me, tool } = await connected("read submit");
  await page.context().addCookies((await me.storageState()).cookies);
  await page.goto((await newTool("A scanner")).authorizeUrl({ scope: "read submit" }));
  await expect(page.getByText("What it submits waits in triage")).toBeVisible();
  await expect(page.getByText("Write in my name")).toHaveCount(0);

  // Saying it to the server anyway changes nothing.
  const { tool: sly } = await connected("read submit", { direct: true });
  expect(sly.tokens!.scope).toBe("read submit");
  const { tool: left } = await connected("read submit direct");
  expect(left.tokens!.scope).toBe("read submit");
  for (const t of [tool, sly, left]) expect(await read(await t.call("POST", `/engagements/${work.id}/findings`, { title: "Proposed" }), 201)).toMatchObject({ state: "triage", ref: null });

  // Nor does asking again when the token is renewed.
  await left.keep(await left.refresh(undefined, { scope: "read submit direct" }));
  expect(left.tokens!.scope).toBe("read submit");
  expect(await read(await left.call("GET", "/me"))).toMatchObject({ connection: { direct: false } });
});

test("evidence goes on what the person may edit, and nowhere else", async () => {
  const { tool } = await connected("direct", { direct: true });
  const { tool: agent } = await connected("read submit");
  const [approved, released, dismissed] = [await findingIn("ready", { number: 901 }), await findingIn("ready", { number: 902, releasedAt: new Date() }), await findingIn("dismissed")];
  const add = (t: McpClient, id: string) => t.call("POST", `/findings/${id}/evidence`, PROOF);
  for (const f of [approved, released]) expect(await read(await add(tool, f.id), 201)).toMatchObject({ addedEvidence: 1 });
  // Without their name it is for the team until a person takes it in, and nothing after the release.
  expect(await read(await add(agent, approved.id), 201)).toMatchObject({ addedEvidence: 1, message: expect.stringContaining("internal for now") });
  expect((await add(agent, released.id)).status()).toBe(409);
  for (const t of [tool, agent]) expect((await add(t, dismissed.id)).status()).toBe(409);
  const evidenceOf = (findingId: string) => prisma.evidence.findMany({ where: { findingId }, orderBy: { order: "asc" }, select: { createdById: true, internal: true } });
  expect(await evidenceOf(approved.id)).toEqual([{ createdById: person.id, internal: false }, { createdById: expect.not.stringMatching(person.id), internal: true }]);
  expect(await evidenceOf(released.id)).toEqual([{ createdById: person.id, internal: false }]);

  // What they log with it is theirs, with the name of the tool, and they can finish it with that tool only.
  const log = `/engagements/${work.id}/log`;
  const { ids } = await read<{ ids: string[] }>(await tool.call("POST", log, { entries: [{ key: "1", startedAt: new Date().toISOString(), tool: "Repeater", target: "https://shop.example" }] }), 201);
  expect((await read<{ entries: object[] }>(await tool.call("GET", log))).entries).toMatchObject([{ id: ids[0], who: person.name, kind: "human", app: "Burp Suite", own: true }]);
  expect((await read<{ entries: object[] }>(await agent.call("GET", log))).entries).toMatchObject([{ id: ids[0], own: false }]);
  expect((await agent.call("PATCH", `${log}/${ids[0]}`, { outcome: "x" })).status()).toBe(403);
  await read(await tool.call("PATCH", `${log}/${ids[0]}`, { outcome: "Nothing" }));
  await read(await agent.call("POST", log, { entries: [{ key: "2", startedAt: new Date().toISOString(), tool: "scanner" }] }), 201);
  expect((await prisma.logEntry.findMany({ where: { engagementId: work.id }, orderBy: { startedAt: "asc" }, select: { who: true } })).map((e) => e.who)).toEqual([person.name, `Burp Suite, for ${person.name}`]);

  // An observer reads and writes nothing, and then their tool reaches nothing.
  await prisma.engagementMember.update({ where: { engagementId_userId: { engagementId: work.id, userId: person.id } }, data: { role: "observer" } });
  expect((await add(tool, approved.id)).status()).toBe(404);
  expect((await tool.call("GET", `/findings/${approved.id}`)).status()).toBe(404);
  await prisma.engagementMember.update({ where: { engagementId_userId: { engagementId: work.id, userId: person.id } }, data: { role: "tester" } });
  await prisma.engagement.update({ where: { id: work.id }, data: { status: "closed" } });
  expect([403, 409]).toContain((await add(tool, approved.id)).status());
});

test("it reaches what was chosen, and what is kept away from AI only in the person's name", async () => {
  const { tool } = await connected("direct", { direct: true });
  // Not chosen, so not there, and the answer is the same as for one that doesn't exist.
  const hidden = await prisma.finding.create({ data: { engagementId: kept.id, title: "Hidden", severity: "low", state: "draft", source: "manual", createdById: person.id } });
  const [there, nowhere] = [await tool.call("GET", `/findings/${hidden.id}`), await tool.call("GET", "/findings/nothing")];
  expect([there.status(), ((await there.json()) as { statusMessage: string }).statusMessage]).toEqual([404, ((await nowhere.json()) as { statusMessage: string }).statusMessage]);
  const codes = async (t: McpClient) => (await read<{ code: string }[]>(await t.call("GET", "/engagements"))).map((e) => e.code).sort();
  expect(await codes(tool)).toEqual([work.code]);

  const { tool: mine } = await connected("direct", { direct: true, everywhere: true, engagementIds: [] });
  const { tool: agent } = await connected("read submit", { everywhere: true, engagementIds: [] });
  expect(await codes(mine)).toEqual([kept.code, work.code]);
  expect(await codes(agent)).toEqual([work.code]);
  expect((await agent.call("GET", `/findings/${hidden.id}`)).status()).toBe(404);
  expect(await read(await mine.call("GET", `/findings/${hidden.id}`))).toMatchObject({ title: "Hidden" });
  // They stop writing findings: it goes back to what an agent reaches, which for them is nothing.
  const viewer = await prisma.role.findUniqueOrThrow({ where: { key: "viewer" } });
  await prisma.user.update({ where: { id: person.id }, data: { roleId: viewer.id } });
  expect((await mine.call("GET", "/engagements")).status()).toBe(401);
});

test("a key for one address doesn't open the other, and one that was used twice ends it", async () => {
  const { tool } = await connected("read submit");
  const { tool: agent } = await connected("read submit", {}, "/api/mcp");
  const crossed = await agent.call("GET", "/me");
  expect(crossed.status()).toBe(401);
  expect(crossed.headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource/api/v1");
  expect((await agent.request({ method: "tools/list" }, tool.tokens!.access_token)).status()).toBe(401);
  const wrong = await tool.refresh(undefined, { resource: `${baseURL}/api/mcp` });
  expect([wrong.status(), ((await wrong.json()) as { error: string }).error]).toEqual([400, "invalid_target"]);
  expect((await tool.call("GET", "/me")).status()).toBe(200);
  // Only the REST API, and never what a browser is for.
  for (const path of ["/api/findings", "/api/account", `/api/engagements/${work.id}`]) expect((await (await newContext()).get(path, { headers: { authorization: `Bearer ${tool.tokens!.access_token}` } })).status(), path).toBe(401);

  const old = tool.tokens!.refresh_token;
  await tool.keep(await tool.refresh());
  await tool.keep(await tool.refresh());
  expect((await tool.refresh(old)).status()).toBe(400);
  expect((await tool.call("GET", "/me")).status()).toBe(401);
  // Signing out from the tool does the same.
  const { tool: other } = await connected("direct", { direct: true });
  expect((await other.revoke(other.tokens!.refresh_token)).status()).toBe(200);
  expect((await other.call("GET", "/me")).status()).toBe(401);
});

test("a tool with all of Flawtrail makes engagements for somebody who plans them", async () => {
  const make = (tool: McpClient, title: string) => tool.call("POST", "/engagements", { title: `${title} ${mark}`, type: "web_app", customer: "own" });
  const everywhere = { everywhere: true, engagementIds: undefined };
  // A pentester doesn't, and neither does their tool.
  const { tool } = await connected("read submit", everywhere);
  expect((await make(tool, "Portal")).status()).toBe(403);

  const role = await prisma.role.create({ data: { key: `e2e-${mark}`, name: "Plans their own", permissions: ["findings.write", "engagements.manage"] } });
  await prisma.user.update({ where: { id: person.id }, data: { roleId: role.id } });
  const made: string[] = [];
  try {
    const one = await read<{ engagementId: string }>(await make(tool, "Portal"), 201);
    made.push(one.engagementId);
    const agentId = (await read<{ id: string }>(await tool.call("GET", "/me"))).id;
    expect(await prisma.engagement.findUniqueOrThrow({ where: { id: one.engagementId } })).toMatchObject({ status: "planned", createdById: agentId });

    // One that writes in their name makes it as they would.
    const { tool: mine } = await connected("read submit direct", { ...everywhere, direct: true });
    const two = await read<{ engagementId: string }>(await make(mine, "Warehouse"), 201);
    made.push(two.engagementId);
    expect(await prisma.engagement.findUniqueOrThrow({ where: { id: two.engagementId } })).toMatchObject({ createdById: person.id });
    expect(await prisma.activityEvent.findFirst({ where: { engagementId: two.engagementId, action: "created_engagement" }, select: { actorId: true } })).toEqual({ actorId: person.id });

    // Let in to some engagements only, or only to read: none.
    for (const choice of [{}, { ...everywhere, scope: "read" }]) expect((await make((await connected("read submit", choice)).tool, "Third")).status()).toBe(403);
  } finally {
    await prisma.engagement.deleteMany({ where: { id: { in: made } } });
    await prisma.user.update({ where: { id: person.id }, data: { roleId: (await prisma.role.findUniqueOrThrow({ where: { key: "pentester" } })).id } });
    await prisma.role.delete({ where: { id: role.id } });
  }
});
