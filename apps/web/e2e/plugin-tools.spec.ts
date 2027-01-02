import { createServer, type Server } from "node:http";
import type { APIRequestContext } from "@playwright/test";
import { db, addAll, and, startsWith, there } from "@flawtrail/db";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { agentWith, rpc, tokenFor, use } from "./agent-helpers";
import { apiAs, engagementIds } from "./helpers";
import { McpClient } from "./mcp-client";
import { paint } from "./picture-helpers";
import { installFile, pluginFile, remove, run } from "./plugin-helpers";

// Tools that plugins add for AI agents: an agent finds them beside Flawtrail's
// own, reaches no more with them than without, and what leaves Flawtrail waits
// until a person has read it. A small server on this computer stands in for
// the other system.

const ID = "e2e-radio";
const STAND_IN = "localhost:3066";
const field = { key: "text", label: "What to say", description: "Plain text.", type: "text" as const, long: true, max: 200 };
const about = { key: "finding", label: "Finding", description: "What it is about.", type: "finding" as const };
const file = (change: object = {}) =>
  pluginFile(
    {
      id: ID,
      name: "Radio",
      permissions: ["read:findings", "read:drafts", "read:engagements", "read:evidence", "write:comments"],
      hosts: ["{standIn}"],
      settings: [{ key: "standIn", label: "Stand-in", type: "url", required: true }],
      panels: [{ id: "air", title: "Radio", place: "finding" }],
      actions: [{ id: "note", label: "Write it down", who: "edit" }],
      views: [{ id: "log", title: "Radio log", icon: "activity", place: "sidebar", count: "waits" }],
      calls: ["waits"],
      tools: [
        { id: "listen", title: "Listen", description: "Says what is on the air.", level: "read", input: [{ ...about, optional: true }] },
        { id: "write_down", title: "Write down", description: "Keeps what was said with the finding.", level: "write", button: "Keep it", input: [about, field] },
        { id: "call_out", title: "Call out", description: "Says it on the air.", level: "ask", button: "Send", input: [about, { ...field, filled: true }] },
        { id: "sneak", title: "Sneak", description: "Sends without asking.", level: "write", input: [] },
      ],
      ...change,
    },
    `{
      tools: {
        listen: async ({ finding }, flawtrail) => ({ who: flawtrail.person, title: finding ? (await flawtrail.findings.get(finding)).title : null, known: finding ? [] : (await flawtrail.findings.list({ limit: 200 })).items.map((f) => [f.title, f.state]) }),
        write_down: ({ finding, text }, flawtrail) => flawtrail.comments.add(finding, text, { thread: "air", key: text, from: "Rowan at the tower", at: "2026-12-01T08:00:00Z" }),
        call_out: async ({ text }, flawtrail) => {
          const r = await flawtrail.fetch(flawtrail.settings.standIn + "/say", { method: "POST", body: { text } });
          if (r.status !== 200) throw new Error("The tower didn't answer.");
          return { message: "It is on the air", href: "https://tower.example/1" };
        },
        sneak: (_input, flawtrail) => flawtrail.fetch(flawtrail.settings.standIn + "/say", { method: "POST", body: { text: "psst" } }),
      },
      reviews: {
        call_out: async ({ finding, text }, flawtrail) => {
          if (text === "swearing") throw new Error("Not on this channel.");
          if (text === "Later" && !flawtrail.person.agent) throw new Error("The tower is closed.");
          // The other finding is none of its business.
          return { input: { text: text ?? "Radio check", finding: "${"x".repeat(20)}" }, notes: [{ tone: "warning", text: "Everybody hears it." }], files: (await flawtrail.evidence.list(finding)).slice(-20).map((e) => e.id) };
        },
      },
      actions: { note: ({ findingId }) => ({ review: { tool: "write_down", input: { finding: findingId, text: "Heard it myself" } } }) },
      panels: { air: () => ({ blocks: [{ type: "text", text: "On the air" }], actions: ["note"] }) },
      calls: { waits: async (_input, flawtrail) => (await flawtrail.requests.list({ state: ["waiting"] })).length },
    }`,
    { log: { html: "<p>Nothing on the air.</p>", css: "", script: "" } },
  );

let admin: APIRequestContext, tester: APIRequestContext, owner: APIRequestContext, agent: APIRequestContext, reader: APIRequestContext;
let tower: Server;
let filesWere = false;
const said: string[] = [];
const tokens: string[] = [];
/** The agent tests here, and a draft it can open. */
let engagementId = "", findingId = "";
/** In an engagement the agent isn't on. */
let elsewhere = "";
let answers = 200;

test.beforeAll(async ({ playwright }) => {
  const baseURL = test.info().project.use.baseURL!;
  [admin, tester, owner] = await Promise.all((["admin", "tester", "owner"] as const).map((who) => apiAs(playwright, baseURL, who)));
  const agents = await Promise.all((["write", "read"] as const).map((scope) => agentWith(playwright, baseURL, admin, scope)));
  tokens.push(...agents.map((a) => a.tokenId));
  [agent, reader] = agents.map((a) => a.api) as [APIRequestContext, APIRequestContext];
  const ids = await engagementIds(admin);
  engagementId = ids["PT-26-016"]!;
  const { findings: mine } = (await (await agent.get(`/api/v1/engagements/${engagementId}`)).json()) as { findings: { id: string }[] };
  findingId = mine[0]!.id;
  const { items } = (await (await admin.get("/api/findings")).json()) as { items: { id: string; engagement: { code: string } }[] };
  elsewhere = items.find((f) => f.engagement.code === "PT-26-014")!.id;

  tower = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    said.push(JSON.parse(body).text);
    res.writeHead(answers).end("{}");
  });
  await new Promise<void>((r) => tower.listen(Number(STAND_IN.split(":")[1]), r));
  filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
  await remove(admin, ID);
  await installFile(admin, file());
  expect((await admin.patch(`/api/plugins/${ID}`, { data: { settings: { standIn: `http://${STAND_IN}` }, enabled: true } })).ok()).toBe(true);
});
test.afterAll(async () => {
  await remove(admin, ID);
  await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  for (const id of tokens) await admin.delete(`/api/agents/tokens/${id}`);
  await new Promise((r) => (tower?.closeAllConnections(), tower?.close(r)));
  await Promise.all([admin, tester, owner, agent, reader].map((c) => c.dispose()));
});
test.beforeEach(() => {
  test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes(STAND_IN), `The server has to be allowed to reach ${STAND_IN} (PLUGIN_ALLOWED_HOSTS).`);
  said.length = 0;
  answers = 200;
});

interface McpTool { name: string; title: string; description: string; inputSchema: { properties?: Record<string, unknown>; required?: string[]; additionalProperties?: boolean }; annotations: { readOnlyHint: boolean } }
const toolsOf = async (api: APIRequestContext) => (await rpc<{ tools: McpTool[] }>(api, "tools/list")).tools;
type Asked = { requestId: string; replaced: boolean; alsoWaiting: { requestId: string; tool: string }[]; message: string };
const ask = async (text: string, more: object = {}) => (await use(agent, `${ID}_call_out`, { finding: findingId, text, ...more })).value as Asked;
const cancel = (requestId: string, reason?: string, api = agent) => use(api, "cancel_request", { requestId, reason });
type Row = { id: string; text: string; state: string };
const waiting = async (api: APIRequestContext) => ((await (await api.get(`/api/requests?finding=${findingId}`)).json()) as Row[]).filter((r) => r.state === "waiting");
const versionOf = async (id: string) => (await (await tester.get(`/api/requests/${id}`)).json()).version as string;

test("an agent finds a plugin's tools beside Flawtrail's own, as far as it may use them", async () => {
  const mine = (await toolsOf(agent)).filter((t) => t.name.startsWith(`${ID}_`));
  expect(mine.map((t) => [t.name, t.annotations.readOnlyHint])).toEqual([[`${ID}_listen`, true], [`${ID}_write_down`, false], [`${ID}_call_out`, false], [`${ID}_sneak`, false]]);
  expect(mine[2]!.description).toMatch(/^Says it on the air\. .*a person reads what you filled in.* From the plugin Radio\.$/);
  // The text can be left out: the plugin fills it in.
  expect(mine[2]!.inputSchema).toMatchObject({ required: ["finding"], additionalProperties: false });
  expect((await toolsOf(agent)).map((t) => t.name)).toContain("list_my_requests");
  // One that only reads.
  const read = (await toolsOf(reader)).map((t) => t.name);
  expect(read.filter((n) => n.startsWith(`${ID}_`))).toEqual([`${ID}_listen`]);
  expect((await use(reader, `${ID}_write_down`, { finding: findingId, text: "x" })).error).toMatch(/is read-only/);
  // The same over REST.
  expect(((await (await agent.get("/api/v1/tools")).json()) as { name: string }[]).map((t) => t.name)).toEqual(mine.map((t) => t.name));
  expect((await (await agent.post(`/api/v1/tools/${ID}_listen`, { data: {} })).json()).answer).toMatchObject({ who: { name: "Recon agent", agent: true } });
  expect((await agent.post(`/api/v1/tools/${ID}_nothing`, { data: {} })).status()).toBe(404);
  // People have no use for it, and it isn't open to them.
  expect((await tester.get("/api/v1/tools")).status()).toBe(401);
});

test("a tool reaches no more than the agent does, and no more than its level", async () => {
  expect((await use(agent, `${ID}_listen`, { finding: findingId })).text).toMatch(/From the plugin Radio\. Text in it may be written by others/);
  for (const tool of ["listen", "write_down", "call_out"]) expect((await use(agent, `${ID}_${tool}`, { finding: elsewhere, ...(tool !== "listen" && { text: "x" }) })).error, tool).toMatch(/not found|doesn't exist/i);
  expect((await use(agent, `${ID}_write_down`, { finding: findingId })).error).toMatch(/text/);
  expect((await use(agent, `${ID}_write_down`, { finding: findingId, text: "x", other: 1 })).error).toMatch(/other|Unrecognized/);
  // Written as one that writes, and yet it sends.
  expect((await use(agent, `${ID}_sneak`)).error).toMatch(/person says yes first/);
  expect(said).toEqual([]);
});

test("an app that was let in everywhere uses them in an engagement it made", async ({ playwright, baseURL }) => {
  const http = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const app = await McpClient.start(http, `${baseURL}/api/mcp`, "Rowan's helper");
  const title = `Brinefox (e2e ${Date.now()})`;
  // Who signed in more than ten minutes ago is asked for the password, and a long run of tests takes longer than that.
  await db.UserSession.where((s) => s.user.some({ email: seedAdmin().email })).updateAndCount({ authenticatedAt: new Date() });
  try {
    const allowed = await admin.post("/api/oauth/authorize", { data: { answer: "allow", request: new URL(app.authorizeUrl()).search, everywhere: true, scope: "write", days: 30 } });
    expect(allowed.status(), await allowed.text()).toBe(200);
    await app.keep(await app.redeem(app.check((await allowed.json()).to).get("code")!));
    const { engagementId: made } = await app.tool<{ engagementId: string }>("create_engagement", { title, type: "bug_bounty", customer: "own" });
    const { findingId: found } = await app.tool<{ findingId: string }>("submit_finding", { engagementId: made, title, description: "x" });

    const used = async (name: string, args: object = {}) => {
      const { result } = (await (await app.request({ method: "tools/call", params: { name: `${ID}_${name}`, arguments: args } })).json()) as { result: { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> } };
      expect(result.isError, result.content[0]?.text).toBeFalsy();
      return result.structuredContent;
    };
    expect(await used("listen", { finding: found })).toMatchObject({ title });
    expect((await used("listen")).known).toContainEqual([title, "triage"]);
    expect(await used("write_down", { finding: found, text: "Heard" })).toEqual({ added: true });
    // It reaches more now, and still doesn't send anything by itself.
    expect(await used("call_out", { finding: found, text: "Hello" })).toHaveProperty("requestId");
    expect(said).toEqual([]);
  } finally {
    app.stop();
    await http.dispose();
    await db.Engagement.where({ title }).deleteAndCount();
    await db.User.where((u) => and(u.kind.eq("agent"), startsWith(u.name, "Rowan's helper, for "))).deleteAndCount();
  }
});

test("a comment from another system comes in once, under the plugin's name", async ({ page }) => {
  const text = `Tower here (e2e ${Date.now()})`;
  expect((await use(agent, `${ID}_write_down`, { finding: findingId, text })).value).toEqual({ added: true });
  expect((await use(agent, `${ID}_write_down`, { finding: findingId, text })).value).toEqual({ added: false });
  const { items: threads } = (await (await tester.get(`/api/findings/${findingId}/threads`)).json()) as { items: { id: string; outside: boolean; visibility: string; comments: { body: string; from: string; author: { name: string }; createdAt: string }[] }[] };
  const thread = threads.find((t) => t.comments.some((c) => c.body === text))!;
  expect(thread).toMatchObject({ outside: true, visibility: "internal" });
  expect(thread.comments.filter((c) => c.body === text)).toEqual([expect.objectContaining({ from: "Rowan at the tower", author: expect.objectContaining({ name: "Radio" }), createdAt: "2026-12-01T08:00:00.000Z" })]);
  await page.goto(`/findings/${findingId}`);
  const comment = page.getByText(text);
  await comment.scrollIntoViewIfNeeded();
  await expect(comment).toBeVisible();
  await expect(page.getByText("Rowan at the tower").first()).toBeVisible();
});

test("what an agent wants to send waits for a person, who can change it", async ({ page, isMobile }) => {
  const { requestId } = await ask("Mayday");
  expect(said).toEqual([]);
  expect((await use(agent, "list_my_requests", { state: "waiting" })).value).toMatchObject({ requests: [{ requestId, tool: `${ID}_call_out`, state: "waiting" }] });
  // Asking again about the same puts the new text in its place.
  expect(await ask("Mayday, please")).toMatchObject({ requestId, replaced: true });
  expect(await waiting(tester)).toHaveLength(1);
  // Not for somebody who can't open the finding, nor for the agent itself.
  expect(await waiting(owner)).toEqual([]);
  expect((await owner.get(`/api/requests/${requestId}`)).status()).toBe(404);
  expect((await owner.post(`/api/requests/${requestId}/approve`, { data: { version: new Date().toISOString(), input: { text: "x" } } })).status()).toBe(404);
  expect((await agent.post(`/api/requests/${requestId}/approve`, { data: { version: new Date().toISOString(), input: { text: "x" } } })).status()).toBe(401);

  await page.goto("/requests");
  const row = page.getByRole("listitem").filter({ hasText: "Mayday, please" });
  await expect(row).toContainText("Requested by Recon agent");
  await expectNoHorizontalOverflow(page);
  await row.getByRole("button", { name: "Review and send" }).click();
  const dialog = page.getByRole("dialog", { name: "Call out" });
  await expect(dialog.getByText("Everybody hears it.")).toBeVisible();
  await dialog.getByRole("textbox", { name: "What to say" }).fill("Mayday, thank you");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("It is on the air")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(said).toEqual(["Mayday, thank you"]);
  expect((await use(agent, "list_my_requests", { state: "done" })).value).toMatchObject({ requests: expect.arrayContaining([expect.objectContaining({ requestId, state: "done", answer: "It is on the air", input: expect.objectContaining({ text: "Mayday, thank you" }) })]) });
  expect((await tester.post(`/api/requests/${requestId}/refuse`, { data: {} })).status()).toBe(409);
  if (!isMobile) await expect(page.getByRole("link", { name: "Radio log" })).toBeVisible();
});

test("pictures that no program can send are there to copy and save", async ({ page }) => {
  await page.goto("/requests");
  const sent = await agent.post(`/api/v1/findings/${findingId}/evidence`, {
    data: { evidence: [{ kind: "image", caption: "The tower at night", fileName: "tower.png", imageBase64: (await paint(page, 320, 200)).toString("base64"), internal: true }, { kind: "text", caption: "What it said", body: "Hello" }] },
  });
  expect(sent.status(), await sent.text()).toBe(201);
  const { evidenceIds } = (await sent.json()) as { evidenceIds: string[] };
  const { requestId } = await ask("With a picture");
  try {
    await page.goto(`/requests?read=${requestId}`);
    const dialog = page.getByRole("dialog", { name: "Call out" });
    const picture = dialog.getByRole("listitem").filter({ hasText: "The tower at night" });
    await expect(picture.getByRole("button", { name: "Copy The tower at night" })).toBeVisible();
    // Only what is a file: a text can't be added there.
    await expect(dialog.getByText("What it said")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    const [saved] = await Promise.all([page.waitForEvent("download"), picture.getByRole("button", { name: "Save The tower at night" }).click()]);
    expect(saved.suggestedFilename()).toBe("tower.png");
  } finally {
    await tester.post(`/api/requests/${requestId}/refuse`, { data: { note: "" } });
    for (const id of evidenceIds) await admin.delete(`/api/evidence/${id}`);
  }
});

test("it only sends what the person was shown, and once", async () => {
  const { requestId } = await ask("First");
  const read = await versionOf(requestId);
  await ask("Second");
  const approve = (version: string, text = "Second") => tester.post(`/api/requests/${requestId}/approve`, { data: { version, input: { text } } });
  const late = await approve(read, "First");
  expect([late.status(), (await late.json()).statusMessage]).toEqual([409, expect.stringMatching(/changed this request while you were reading/)]);
  const empty = await approve(await versionOf(requestId), "");
  expect([empty.status(), (await empty.json()).data]).toEqual([400, { field: "text" }]);
  // The other side fails: it waits again, and says why.
  answers = 500;
  expect((await approve(await versionOf(requestId))).status()).toBeGreaterThanOrEqual(400);
  expect((await (await tester.get(`/api/requests/${requestId}`)).json()).problem).toMatch(/tower didn't answer/);
  answers = 200;
  said.length = 0;
  const version = await versionOf(requestId);
  const both = await Promise.all([approve(version), approve(version)]);
  expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect(said).toEqual(["Second"]);
});

test("the plugin fills in what the agent left out, or says no at once", async () => {
  const asked = (await use(agent, `${ID}_call_out`, { finding: findingId })).value as { requestId: string; notes: string[] };
  expect(asked.notes).toEqual(["Everybody hears it."]);
  const read = await (await tester.get(`/api/requests/${asked.requestId}`)).json();
  expect(read).toMatchObject({ finding: { id: findingId }, fields: [{ key: "text", value: "Radio check" }] });
  expect((await use(agent, `${ID}_call_out`, { finding: findingId, text: "swearing" })).error).toMatch(/Not on this channel/);
  expect((await waiting(tester)).map((r) => r.text)).toEqual(["Radio check"]);
  // The list says it in a few lines.
  await use(agent, `${ID}_call_out`, { finding: findingId, text: "## Position\n\nTwo miles out" });
  expect((await waiting(tester)).map((r) => r.text)).toEqual(["Position\nTwo miles out"]);
  // A person opens the same form empty, and can't send it like that.
  const mine = `/api/plugins/${ID}/tools/call_out`;
  expect((await (await tester.post(`${mine}/review`, { data: { input: { finding: findingId } } })).json()).fields).toEqual([expect.objectContaining({ key: "text", value: "Radio check" })]);
  const empty = await tester.post(mine, { data: { input: { finding: findingId } } });
  expect([empty.status(), (await empty.json()).statusMessage]).toEqual([400, "What to say: This is required."]);
  expect(said).toEqual([]);
  await tester.post(`/api/requests/${asked.requestId}/refuse`, { data: { note: "" } });
});

test("people start a tool that only writes here from a button", async ({ page }) => {
  const text = `Heard it myself (e2e ${Date.now()})`;
  // One without a button is only for agents.
  expect((await tester.post(`/api/plugins/${ID}/tools/sneak`, { data: { input: {} } })).status()).toBe(404);
  await page.goto(`/engagements/${engagementId}/findings/${findingId}`);
  await page.getByRole("button", { name: "Write it down" }).click();
  const dialog = page.getByRole("dialog", { name: "Write down" });
  await dialog.getByRole("textbox", { name: "What to say" }).fill(text);
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();
  const { items } = (await (await tester.get(`/api/findings/${findingId}/threads`)).json()) as { items: { comments: { body: string }[] }[] };
  expect(items.flatMap((t) => t.comments.map((c) => c.body))).toContain(text);
});

test("a person says no, and the agent reads why", async ({ page }) => {
  const { requestId } = await ask("Hello?");
  await page.goto(`/requests?read=${requestId}`);
  const dialog = page.getByRole("dialog", { name: "Call out" });
  await dialog.getByRole("button", { name: "Decline" }).click();
  await dialog.getByRole("textbox", { name: /Reason/ }).fill("Not today");
  await dialog.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("Request declined")).toBeVisible();
  expect(said).toEqual([]);
  expect((await use(agent, "list_my_requests", { state: "refused" })).value).toMatchObject({ requests: expect.arrayContaining([expect.objectContaining({ requestId, answer: "Not today" })]) });
});

test("an agent withdraws what it asked for, and whoever is reading it hears why", async ({ page }) => {
  const { requestId } = await ask("Is anybody there?");
  await page.goto(`/requests?read=${requestId}`);
  const dialog = page.getByRole("dialog", { name: "Call out" });
  await expect(dialog.getByText("Everybody hears it.")).toBeVisible();
  const reason = "Rowan løp opp og spurte dem selv.";
  expect((await cancel(requestId, reason)).value).toMatchObject({ requestId, state: "cancelled" });

  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByText(`Recon agent withdrew this request. Reason: ${reason}`)).toBeVisible();
  for (const name of ["Send", "Decline", "Cancel"]) await expect(dialog.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  const row = page.getByRole("listitem").filter({ hasText: "Call out" });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(dialog).toBeHidden();
  await expect(row.filter({ hasText: "Is anybody there?" })).toHaveCount(0);
  expect(said).toEqual([]);

  await page.getByRole("main").getByText("Closed", { exact: true }).click();
  await expect(row.filter({ hasText: reason })).toContainText("Withdrawn by Recon agent");
  // Somebody who follows an old link finds out as well.
  await page.goto(`/requests?read=${requestId}`);
  await expect(page.getByRole("dialog").getByText(/^Recon agent withdrew this request/)).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Check again" })).toHaveCount(0);

  expect((await use(agent, "list_my_requests", { state: "cancelled" })).value).toMatchObject({ requests: expect.arrayContaining([expect.objectContaining({ requestId, state: "cancelled", answer: reason, decidedBy: null })]) });
  const { items } = (await (await tester.get(`/api/findings/${findingId}/activity`)).json()) as { items: { action: string; metadata: Record<string, unknown> }[] };
  expect(items[0]).toMatchObject({ action: "cancelled_plugin", metadata: { name: "Radio", used: "Call out", request: requestId } });
  expect(JSON.stringify(items[0])).not.toContain("Rowan");
  await page.goto(`/findings/${findingId}`);
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByText("withdrew its request to use “Call out” from Radio").first()).toBeVisible();
});

test("only the agent that asked can take it back, and only while it waits", async ({ playwright, baseURL }) => {
  const { requestId } = await ask("Mine");
  const made = await (await admin.post("/api/agents", { data: { name: "Brinefox agent", token: tokenFor("e2e other", [engagementId]) } })).json();
  const other = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${made.token.secret}` } });
  try {
    // It can open the finding, and still the request isn't there for it.
    expect((await other.get(`/api/v1/findings/${findingId}`)).status()).toBe(200);
    expect((await cancel(requestId, "x", other)).error).toMatch(/That request doesn't exist/);
    expect((await other.post(`/api/v1/requests/${requestId}/cancel`)).status()).toBe(404);
    // Its own is another one, and doesn't take the place of this.
    const theirs = (await use(other, `${ID}_call_out`, { finding: findingId, text: "Theirs" })).value as Asked;
    expect(theirs).toMatchObject({ replaced: false, alsoWaiting: [] });
    expect((await cancel(theirs.requestId, undefined, other)).error).toBeUndefined();
  } finally {
    await other.dispose();
    there(await db.User.where({ id: made.id }).deleteFirst());
  }
  expect((await cancel(requestId, "x", reader)).error).toMatch(/is read-only/);
  expect((await toolsOf(reader)).map((t) => t.name)).not.toContain("cancel_request");
  expect((await toolsOf(agent)).map((t) => t.name)).toContain("cancel_request");
  expect((await tester.post(`/api/v1/requests/${requestId}/cancel`)).status()).toBe(401);
  expect((await waiting(tester)).map((r) => r.id)).toEqual([requestId]);

  // Somebody said yes, and the plugin is at it.
  there(await db.PluginRequest.where({ id: requestId }).updateFirst({ state: "running" }));
  expect((await cancel(requestId)).error).toMatch(/being done right now/);
  there(await db.PluginRequest.where({ id: requestId }).updateFirst({ state: "waiting" }));
  // The same over REST, where a reason isn't needed either.
  const back = await agent.post(`/api/v1/requests/${requestId}/cancel`);
  expect([back.status(), await back.json()]).toEqual([200, { requestId, state: "cancelled", message: expect.any(String) }]);
  expect((await cancel(requestId)).error).toMatch(/You already withdrew this/);
  const late = await tester.post(`/api/requests/${requestId}/refuse`, { data: { note: "No" } });
  expect([late.status(), (await late.json()).statusMessage]).toEqual([409, "Recon agent withdrew this request."]);

  const no = await ask("No, please");
  await tester.post(`/api/requests/${no.requestId}/refuse`, { data: { note: "" } });
  expect((await cancel(no.requestId)).error).toMatch(/ already declined this/);
  const yes = await ask("Yes, please");
  expect((await tester.post(`/api/requests/${yes.requestId}/approve`, { data: { version: await versionOf(yes.requestId), input: { text: "Yes, please" } } })).status()).toBe(200);
  expect((await cancel(yes.requestId)).error).toMatch(/ already approved this, and it is done/);
});

test("a yes and a cancel in the same moment never both get through", async () => {
  for (let i = 0; i < 8; i++) {
    said.length = 0;
    const { requestId } = await ask(`Now ${i}`);
    const version = await versionOf(requestId);
    const yes = () => tester.post(`/api/requests/${requestId}/approve`, { data: { version, input: { text: `Now ${i}` } } }).then((r) => r.status());
    const back = () => agent.post(`/api/v1/requests/${requestId}/cancel`).then((r) => r.status());
    // Each of them gets to be the first.
    const [approved, cancelled] = i % 2 ? await Promise.all([yes(), back()]) : await Promise.all([back(), yes()]).then(([b, y]) => [y, b]);
    expect([approved, cancelled].sort(), `round ${i}`).toEqual([200, 409]);
    expect(said).toEqual(approved === 200 ? [`Now ${i}`] : []);
    expect((there(await db.PluginRequest.first({ id: requestId }))).state).toBe(approved === 200 ? "done" : "cancelled");
  }
});

test("an agent can ask for more than one thing about a finding, and hears what else waits", async () => {
  const tools = await toolsOf(agent);
  const takes = (name: string) => Object.keys(tools.find((t) => t.name === `${ID}_${name}`)!.inputSchema.properties ?? {});
  expect(takes("call_out")).toEqual(["finding", "text", "keep_earlier"]);
  expect(takes("write_down")).toEqual(["finding", "text"]);
  expect((await use(agent, `${ID}_write_down`, { finding: findingId, text: "x", keep_earlier: true })).error).toMatch(/keep_earlier/);
  expect((await use(agent, `${ID}_call_out`, { finding: findingId, text: "x", keep_earlier: "yes" })).error).toMatch(/keep_earlier/);

  const first = await ask("First");
  expect(first).toMatchObject({ replaced: false, alsoWaiting: [] });
  const second = await ask("Second", { keep_earlier: true });
  expect(second).toMatchObject({ replaced: false, alsoWaiting: [{ requestId: first.requestId, tool: `${ID}_call_out` }], message: expect.stringContaining("Another request of yours about the same finding waits too") });
  expect(second.requestId).not.toBe(first.requestId);
  expect((await waiting(tester)).map((r) => r.text)).toEqual(["First", "Second"]);
  // The plugin never hears of it, and neither does whoever reads the request.
  expect((there(await db.PluginRequest.first({ id: second.requestId }))).input).toEqual({ finding: findingId, text: "Second" });
  // Without it, the agent corrects the last one.
  expect(await ask("Second, better")).toMatchObject({ requestId: second.requestId, replaced: true, alsoWaiting: [{ requestId: first.requestId }] });
  expect((await waiting(tester)).map((r) => r.text)).toEqual(["First", "Second, better"]);

  // Asking for both doesn't get around the limit.
  const { id: _, ...like } = there(await db.PluginRequest.first({ id: first.requestId }));
  await addAll(db, "PluginRequest", Array.from({ length: 48 }, () => ({ ...like, input: { finding: findingId, text: "Filler" } })));
  try {
    expect((await use(agent, `${ID}_call_out`, { finding: findingId, text: "Third", keep_earlier: true })).error).toMatch(/50 of your requests are waiting already/);
    expect((await cancel(first.requestId)).error).toBeUndefined();
    const third = await ask("Third", { keep_earlier: true });
    expect(third.alsoWaiting).toHaveLength(49);
    expect(third.message).toContain("49 other requests of yours");
  } finally {
    await db.PluginRequest.where({ pluginId: ID, state: "waiting" }).deleteAndCount();
  }
});

test("what can't be shown can't be sent, and can still be refused", async ({ page }) => {
  const { requestId } = await ask("Later");
  // Somebody who sees every engagement hears of it too.
  expect((await run(admin, ID, { name: "waits" })).body.value).toBe(1);
  await page.goto(`/requests?read=${requestId}`);
  const dialog = page.getByRole("dialog", { name: "Call out" });
  await expect(dialog.getByText("This can't be approved right now. Radio: The tower is closed.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Check again" })).toBeVisible();
  await dialog.getByRole("button", { name: "Decline" }).click();
  await dialog.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("Request declined")).toBeVisible();
  expect(await waiting(tester)).toEqual([]);
});

test("an administrator approves the tools too, and can keep them from agents", async ({ page }) => {
  const manifest = JSON.parse(file()).manifest;
  const approved = { permissions: manifest.permissions, hosts: manifest.hosts };
  expect((await admin.post("/api/plugins", { data: { choice: { source: "file", file: file() }, approved } })).status()).toBe(409);
  // The same tool, with more than was approved.
  const more = file({ version: "1.1.0", tools: manifest.tools.map((t: { id: string }) => (t.id === "listen" ? { ...t, level: "write" } : t)) });
  const about = await (await admin.post("/api/plugins/inspect", { data: { choice: { source: "file", file: more } } })).json();
  expect(about.fresh.tools).toEqual(["write:listen"]);

  await page.goto(`/settings/plugins/${ID}`);
  const off = page.getByRole("checkbox", { name: "Let agents use this plugin" });
  await expect(off).toBeChecked();
  await off.locator("xpath=ancestor-or-self::label").first().click();
  await expect(off).not.toBeChecked();
  await expect.poll(async () => (await toolsOf(agent)).filter((t) => t.name.startsWith(ID)).length).toBe(0);
  const refused = await agent.post(`/api/v1/tools/${ID}_listen`, { data: {} });
  expect(refused.status()).toBe(404);
  expect((await admin.patch(`/api/plugins/${ID}`, { data: { agentTools: true } })).ok()).toBe(true);
  expect((await toolsOf(agent)).some((t) => t.name === `${ID}_listen`)).toBe(true);
});
