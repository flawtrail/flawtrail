import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { tokenFor, use } from "./agent-helpers";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Settings, Agents and tokens: an agent and its token are made in one dialog,
// with what it may do and where. Then the token is used for that, and for more.
// What each right lets a token do is in test/agent-tokens.test.ts.

const mark = randomBytes(3).toString("hex");
const NAME = `Night scanner ${mark}`;
const contexts: APIRequestContext[] = [];
let admin: APIRequestContext;
let withToken: (secret: string) => Promise<APIRequestContext>;
let shop: { id: string; code: string; title: string };
let bank: { id: string; code: string; title: string };

test.beforeEach(async ({ playwright, baseURL }) => {
  seedAdmin(); // loads .env, so the database address is known
  admin = await apiAs(playwright, baseURL!, "admin");
  contexts.push(admin);
  withToken = async (secret) => {
    const c = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: `Bearer ${secret}` } });
    contexts.push(c);
    return c;
  };
  const make = (code: string, title: string) => prisma.engagement.create({ data: { code: `${code}-${randomBytes(3).toString("hex")}`, title: `${title} ${mark}`, type: "web_app", status: "active", label: "internal" }, select: { id: true, code: true, title: true } });
  shop = await make("TKA", "Webshop");
  bank = await make("TKB", "Bank");
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  const agents = (await prisma.user.findMany({ where: { kind: "agent", name: { contains: mark } }, select: { id: true } })).map((a) => a.id);
  await prisma.engagement.deleteMany({ where: { OR: [{ id: { in: [shop.id, bank.id] } }, { createdById: { in: agents } }] } });
  await prisma.activityEvent.deleteMany({ where: { actorId: { in: agents } } });
  await prisma.user.deleteMany({ where: { id: { in: agents } } });
});

const secretIn = async (page: Page) => (await page.getByRole("dialog").locator("code").first().innerText()).trim();
const codes = async (api: APIRequestContext) => ((await (await api.get("/api/v1/engagements")).json()) as { code: string }[]).map((e) => e.code).sort();

test("an agent with a token that makes engagements, in one dialog", async ({ page }) => {
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: "New agent" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New agent" });
  const make = dialog.getByRole("button", { name: "Make agent and token" });
  await expect(make).toBeDisabled();
  await dialog.getByLabel("Name", { exact: true }).fill(NAME);

  // Reading can't be left out, and making engagements has to be chosen.
  const box = (name: string) => dialog.getByRole("checkbox", { name });
  await expect(box("Read")).toBeDisabled();
  for (const on of ["Hand in findings", "Keep the activity log", "Import scans"]) await expect(box(on)).toBeChecked();
  await expect(box("Make engagements")).not.toBeChecked();
  await dialog.getByText("Keep the activity log").click();

  // Only where it is ticked: nothing ticked is no token.
  await dialog.getByText("Also those it is added to later").click();
  await expect(make).toBeDisabled();
  await dialog.getByText("Make engagements").click();
  await expect(make).toBeEnabled();
  if (await dialog.getByLabel("Find an engagement").count()) await dialog.getByLabel("Find an engagement").fill(shop.code);
  await dialog.getByText(shop.title).click();
  await expectNoHorizontalOverflow(page);
  await make.click();

  const done = page.getByRole("dialog", { name: "Copy the token now" });
  await expect(done).toContainText(`${NAME} may read, hand in findings, import scans and make engagements. This token works in ${shop.code}.`);
  const secret = await secretIn(page);
  expect(secret).toMatch(/^sk_/);
  for (const [way, part] of [["Claude Code", "claude mcp add"], ["Other AI agents", '"mcpServers"'], ["Script", "export FLAWTRAIL_TOKEN="]] as const) {
    await done.getByText(way, { exact: true }).click();
    await expect(done.locator("pre")).toContainText(part);
    await expect(done.locator("pre")).toContainText(secret);
  }
  // A press beside it doesn't lose the token.
  await page.mouse.click(2, 2);
  await expect(done).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await done.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(secret)).toHaveCount(0);

  const agent = await withToken(secret);
  expect(await codes(agent)).toEqual([shop.code]);
  expect((await (await agent.get("/api/v1/me")).json()).token).toMatchObject({ may: ["findings", "imports", "engagements"], engagementIds: [shop.id] });
  const res = await agent.post("/api/v1/engagements", { data: { title: `Portal ${mark}`, type: "web_app", customer: "own", scope: [{ kind: "url", value: "https://portal.example.com" }] } });
  expect(res.status(), await res.text()).toBe(201);
  const made = (await res.json()) as { engagementId: string; code: string };
  expect(await codes(agent)).toEqual([made.code, shop.code].sort());
  expect((await agent.post(`/api/v1/engagements/${made.engagementId}/notes`, { data: { body: "Hello" } })).status()).toBe(403);
  // The others stay closed to it, and somebody leads what it made.
  expect((await agent.get(`/api/v1/engagements/${bank.id}`)).status()).toBe(404);
  expect(await prisma.engagementMember.findMany({ where: { engagementId: made.engagementId }, select: { role: true }, orderBy: { role: "asc" } })).toEqual([{ role: "agent" }, { role: "lead" }]);
});

test("another token is one press from its row, and stops when it is revoked", async ({ page }) => {
  const { id } = (await (await admin.post("/api/agents", { data: { name: NAME, ownerId: ((await (await admin.get("/api/auth/me")).json()) as { user: { id: string } }).user.id } })).json()) as { id: string };
  await prisma.engagementMember.create({ data: { engagementId: shop.id, userId: id, role: "agent" } });
  await page.goto("/settings/agents");
  await page.getByRole("button", { name: `New token for ${NAME}` }).click();
  const dialog = page.getByRole("dialog", { name: `New token for ${NAME}` });
  // Where the agent is already is ticked, and stays so as long as it follows the agent.
  await expect(dialog.getByRole("checkbox", { name: shop.title })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: shop.title })).toBeDisabled();
  for (const off of ["Hand in findings", "Keep the activity log", "Import scans"]) await dialog.getByText(off).click();
  await dialog.getByRole("button", { name: "Make token" }).click();
  await page.getByRole("dialog", { name: "Copy the token now" }).waitFor();
  const agent = await withToken(await secretIn(page));
  await page.getByRole("button", { name: "Done" }).click();

  expect(await codes(agent)).toEqual([shop.code]);
  const res = await agent.post(`/api/v1/engagements/${shop.id}/findings`, { data: { title: "X", severity: "low", description: "x" } });
  expect(res.status()).toBe(403);
  expect(await res.text()).toContain("read-only");
  expect((await use(agent, "create_engagement", { title: "X", type: "api" })).error).toContain("read-only");

  await page.getByRole("row", { name: new RegExp(NAME) }).getByText(NAME).click();
  const sheet = page.getByRole("dialog", { name: NAME });
  await expect(sheet.getByText("May read. Works in every engagement it is on.")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await sheet.getByRole("button", { name: "Revoke Default" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke", exact: true }).click();
  await expect(sheet.getByText("Revoked", { exact: true })).toBeVisible();
  expect((await agent.get("/api/v1/me")).status()).toBe(401);
});

test("nobody gives a token more than they have, or has it make engagements for somebody else", async ({ playwright, baseURL }) => {
  const role = await prisma.role.create({ data: { key: `e2e-${mark}`, name: `Looks after agents ${mark}`, permissions: ["findings.write", "agents.manage"] } });
  const me = ((await (await admin.get("/api/auth/me")).json()) as { user: { id: string } }).user.id;
  const password = randomBytes(18).toString("base64url");
  const email = `keeper-${mark}@e2e.example`;
  const { id: keeperId } = (await (await admin.post("/api/users", { data: { email, password, name: "A keeper", roleId: role.id } })).json()) as { id: string };
  try {
    const keeper = await playwright.request.newContext({ baseURL: baseURL!, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL! } });
    contexts.push(keeper);
    expect((await keeper.post("/api/auth/login", { data: { email, password } })).status()).toBe(200);
    expect(await (await keeper.get("/api/agents/options")).json()).toMatchObject({ plans: false, engagements: [] });

    const refused = async (status: number, body: object, part: string) => {
      const r = await keeper.post("/api/agents", { data: { name: `${NAME} x`, ownerId: me, token: { ...tokenFor("t"), ...body } } });
      expect(r.status(), await r.text()).toBe(status);
      expect(await r.text()).toContain(part);
    };
    await refused(403, { rights: ["engagements"] }, "You can't plan engagements yourself");
    await refused(409, { everywhere: false, engagementIds: [shop.id] }, "You can't add the agent");
    await refused(400, { everywhere: false }, "Choose at least one engagement");
    // Refused means that no agent was made either.
    expect(await prisma.user.count({ where: { name: `${NAME} x` } })).toBe(0);

    // The administrator's agent makes engagements in their name. The keeper can't point it at anybody else.
    const { id, token } = (await (await admin.post("/api/agents", { data: { name: NAME, ownerId: me, token: { ...tokenFor("t"), rights: ["engagements"] } } })).json()) as { id: string; token: { secret: string } };
    const other = await keeper.patch(`/api/agents/${id}`, { data: { ownerId: keeperId } });
    expect(other.status(), await other.text()).toBe(403);
    // When whoever looks after it can't plan any more, it says what to do.
    expect((await admin.patch(`/api/agents/${id}`, { data: { ownerId: keeperId } })).status()).toBe(200);
    const res = await (await withToken(token.secret)).post("/api/v1/engagements", { data: { title: `No ${mark}`, type: "api", customer: "own" } });
    expect(res.status()).toBe(403);
    expect(await res.text()).toContain("A keeper looks after this agent and can't plan engagements");
  } finally {
    await prisma.user.updateMany({ where: { ownerId: keeperId }, data: { ownerId: null } });
    await prisma.activityEvent.deleteMany({ where: { actorId: keeperId } });
    await prisma.user.delete({ where: { id: keeperId } });
    await prisma.role.delete({ where: { id: role.id } });
  }
});
