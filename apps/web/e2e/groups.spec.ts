import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { PEOPLE, seedAdmin, storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { singleSignOn } from "./sign-in-service";

// Groups of people, several fixers on one finding, and owners who bring in the
// technical people themselves. The walls between customers are in customers.spec.ts.

const stamp = randomBytes(3).toString("hex");
const DEVELOPER = "ida.nygaard@nordlys.example";
const groups: string[] = [];
const people: string[] = [];
const contexts: APIRequestContext[] = [];

const person = (email: string) => prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, name: true } });
async function group(data: { source?: string; externalId?: string; members?: string[]; customerId?: string } = {}) {
  const { members = [], ...rest } = data;
  const g = await prisma.group.create({ data: { name: `Group ${stamp} ${groups.length}`, ...rest, members: { create: members.map((userId) => ({ userId })) } } });
  groups.push(g.id);
  return g;
}
async function newPerson(name: string) {
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "developer" } });
  const u = await prisma.user.create({ data: { email: `${name.toLowerCase().replaceAll(" ", ".")}-${stamp}@e2e.example`, name, roleId: role.id } });
  people.push(u.id);
  return u;
}
async function signedIn(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, email: string) {
  const api = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL } });
  contexts.push(api);
  expect((await api.post("/api/auth/login", { data: { email, password: seedAdmin().password } })).ok()).toBe(true);
  return api;
}
/** One that Maria looks after, was released, and nobody else has to do with. */
async function finding() {
  const f = await prisma.finding.findFirstOrThrow({ where: { system: { key: "PORTAL" }, releasedAt: { not: null }, status: { in: ["open", "in_progress"] } }, include: { fixers: true, fixerGroups: true }, orderBy: { id: "asc" } });
  return f;
}
let before: Awaited<ReturnType<typeof finding>>;

test.beforeEach(async () => {
  seedAdmin(); // loads .env, so the database address is known
  before = await finding();
  await prisma.finding.update({ where: { id: before.id }, data: { fixers: { deleteMany: {} }, fixerGroups: { deleteMany: {} } } });
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  await prisma.group.deleteMany({ where: { id: { in: groups.splice(0) } } });
  await prisma.user.deleteMany({ where: { id: { in: people.splice(0) } } });
  await prisma.finding.update({
    where: { id: before.id },
    data: { status: before.status, statusChangedAt: before.statusChangedAt, ticket: before.ticket, fixers: { deleteMany: {}, create: before.fixers.map(({ userId, createdAt }) => ({ userId, createdAt })) }, fixerGroups: { deleteMany: {}, create: before.fixerGroups.map(({ groupId, createdAt }) => ({ groupId, createdAt })) } },
  });
});
test.afterAll(() => prisma.$disconnect());

test("an administrator makes a group and says who is in it", async ({ page }) => {
  const name = `Meter team ${stamp}`;
  await page.goto("/settings/groups");
  await page.getByRole("button", { name: "New group" }).first().click();
  const sheet = page.getByRole("dialog", { name: "New group" });
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel("Description").fill("Look after the meters.");
  for (const who of ["Ida Nygaard", "Mikkel Sand"]) {
    await sheet.getByRole("textbox", { name: "Add a person" }).fill(who.slice(0, 5));
    await sheet.getByRole("option", { name: who }).click();
  }
  await expectNoHorizontalOverflow(page);
  await sheet.getByRole("button", { name: "Add group" }).click();
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toBeVisible();
  const g = await prisma.group.findFirstOrThrow({ where: { name }, include: { members: { include: { user: true } } } });
  groups.push(g.id);
  expect(g.members.map((m) => m.user.name).sort()).toEqual(["Ida Nygaard", "Mikkel Sand"]);
  await expectNoHorizontalOverflow(page);

  await row.click();
  const edit = page.getByRole("dialog", { name });
  await edit.getByRole("button", { name: "Remove Mikkel Sand" }).click();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect.poll(() => prisma.groupMember.count({ where: { groupId: g.id } })).toBe(1);

  await row.click();
  await edit.getByRole("button", { name: "Delete group" }).click();
  await page.getByRole("dialog", { name: "Delete group" }).getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
});

test.describe("an owner", () => {
  test.use({ storageState: storageFor("owner") });

  test("asks a person and a group to fix it, and each of them can", async ({ page, playwright, baseURL }) => {
    const alone = await newPerson("Robin Alone");
    const g = await group({ members: [(await person(DEVELOPER)).id] });
    const ida = await signedIn(playwright, baseURL!, DEVELOPER);
    await page.goto(`/findings/${before.id}`);
    const panel = page.getByRole("region", { name: "Remediation" }).first();
    const ask = async (button: string, name: string) => {
      await panel.getByRole("button", { name: button }).click();
      await page.getByPlaceholder("Search people and groups").fill(name);
      await page.getByRole("option", { name }).click();
      await expect(panel.getByRole("button", { name, exact: false }).first()).toBeVisible();
    };
    await ask("Ask someone to fix it", alone.name);
    await ask("Add another", g.name);
    await expectNoHorizontalOverflow(page);
    await expect(panel).toContainText("In progress");
    // The card behind a group says who is in it.
    await panel.getByRole("button", { name: `Who is in ${g.name}` }).or(panel.getByTitle(`Who is in ${g.name}`)).first().click();
    await expect(page.getByRole("dialog").getByRole("link", { name: /Ida Nygaard/ })).toBeVisible();
    await page.keyboard.press("Escape");

    const mine = (await (await ida.get("/api/findings?scope=mine")).json()) as { items: { id: string; fixers: { kind: string; name: string }[] }[] };
    expect(mine.items.find((f) => f.id === before.id)?.fixers.map((p) => [p.kind, p.name])).toEqual([["person", alone.name], ["group", g.name]]);
    expect((await ida.post(`/api/findings/${before.id}/remediation`, { data: { ticket: `WEB-${stamp}` } })).ok()).toBe(true);

    await panel.getByRole("button", { name: `${alone.name} no longer fixes it` }).click();
    await expect(panel.getByText(alone.name)).toHaveCount(0);
    await page.getByRole("tab", { name: "Activity" }).click();
    await expect(page.getByText(`took ${alone.name} off the fix`).first()).toBeVisible();
    expect(await prisma.findingFixer.count({ where: { findingId: before.id } })).toBe(0);
    expect(await prisma.findingFixerGroup.count({ where: { findingId: before.id } })).toBe(1);
  });

  test("adds technical people to their own system, and changes nothing else about it", async ({ page, playwright, baseURL }) => {
    const alone = await newPerson("Robin Alone");
    const system = await prisma.system.findUniqueOrThrow({ where: { key: "PORTAL" }, include: { owners: true, ownerGroups: true } });
    await page.goto(`/systems/${system.id}`);
    const owners = page.getByRole("region", { name: "Owners" });
    await owners.getByRole("button", { name: "Add somebody" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Add somebody technical" }).fill("Robin");
    await dialog.getByRole("option", { name: alone.name }).click();
    // Who owns it stays as it is.
    await expect(dialog.getByRole("button", { name: "Remove Maria Haugen" })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(owners.getByRole("button", { name: alone.name })).toBeVisible();

    const list = [...(await prisma.systemOwner.findMany({ where: { systemId: system.id } })).map((o) => ({ kind: "person", id: o.userId, role: o.role })), ...system.ownerGroups.map((o) => ({ kind: "group", id: o.groupId, role: o.role }))];
    const put = async (api: APIRequestContext, owners: object[], at = system.id) => (await api.put(`/api/systems/${at}/owners`, { data: { owners } })).status();
    const maria = await apiAs(playwright, baseURL!, "owner");
    const ida = await signedIn(playwright, baseURL!, DEVELOPER);
    contexts.push(maria);
    const other = await person(PEOPLE.tester);
    expect(await put(maria, [...list, { kind: "person", id: other.id, role: "owner" }])).toBe(403);
    expect(await put(maria, list.map((o) => ({ ...o, role: "owner" })))).toBe(403);
    expect(await put(maria, list.filter((o) => o.role !== "owner"))).toBe(403);
    // Somebody technical adds nobody, and an owner nobody elsewhere.
    expect(await put(ida, list)).toBe(403);
    const elsewhere = await prisma.system.findFirstOrThrow({ where: { customerId: null, archived: false, owners: { none: { user: { email: PEOPLE.owner } } }, ownerGroups: { none: { group: { members: { some: { user: { email: PEOPLE.owner } } } } } } } });
    expect([403, 404]).toContain(await put(maria, [], elsewhere.id));
    expect(await put(maria, list.filter((o) => o.id !== alone.id))).toBe(200);
    expect(await prisma.systemOwner.count({ where: { systemId: system.id } })).toBe(system.owners.length);
  });
});

test.describe("a sign-in service", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const sees = async (page: Page) => (await page.request.get(`/api/findings/${before.id}`)).ok();
  const signIn = async (page: Page) => {
    await page.context().clearCookies();
    await page.goto("/api/auth/oauth/oidc");
    await expect(page).not.toHaveURL(/login/);
  };

  test("says who is in a group, each time they sign in", async ({ page }) => {
    const p = await newPerson("Robin Synced");
    const theirs = await group({ source: "oidc", externalId: "portal-developers" });
    const byHand = await group({ members: [p.id] });
    const wrong = await group({ source: "microsoft", externalId: "portal-developers" });
    await prisma.findingFixerGroup.create({ data: { findingId: before.id, groupId: theirs.id } });
    const provider = await singleSignOn({ ...p, claims: { realm: { groups: ["portal-developers", "everybody"] } } }, { groupSync: true, groupsClaim: "realm.groups" });
    const isIn = async () => (await prisma.groupMember.findMany({ where: { userId: p.id } })).map((m) => m.groupId).sort();
    try {
      await signIn(page);
      expect(await isIn()).toEqual([byHand.id, theirs.id].sort());
      expect(await sees(page)).toBe(true);
      expect(await prisma.activityEvent.count({ where: { action: "synced_groups", entityId: p.id } })).toBe(1);
      expect(await prisma.groupMember.count({ where: { groupId: wrong.id } })).toBe(0);
      // Too many for the answer, so it says only where to ask: nothing is known, and nothing changes.
      provider.person = { ...p, claims: { hasgroups: true } };
      await signIn(page);
      expect(await isIn()).toEqual([byHand.id, theirs.id].sort());
      // In none of them any more.
      provider.person = { ...p, claims: { realm: { groups: [] } } };
      await signIn(page);
      expect(await isIn()).toEqual([byHand.id]);
      expect(await sees(page)).toBe(false);
    } finally {
      await provider.stop();
    }
  });

  test("is asked for groups only when that is turned on, and nobody changes them by hand", async ({ page, playwright, baseURL }) => {
    const p = await newPerson("Robin Synced");
    const theirs = await group({ source: "oidc", externalId: "a" });
    const provider = await singleSignOn({ ...p, claims: { groups: ["a"] } });
    const admin = await apiAs(playwright, baseURL!, "admin");
    contexts.push(admin);
    try {
      await signIn(page);
      expect(await prisma.groupMember.count({ where: { groupId: theirs.id } })).toBe(0);
      expect((await prisma.oAuthIdentity.findFirstOrThrow({ where: { userId: p.id } })).groupsAt).toBeNull();
      expect((await admin.post("/api/groups", { data: { name: `New ${stamp}`, source: "oidc", externalId: "a" } })).status()).toBe(409);

      await prisma.authProvider.update({ where: { id: "oidc" }, data: { groupSync: true } });
      await signIn(page);
      expect(await prisma.groupMember.count({ where: { groupId: theirs.id } })).toBe(1);
      // A new one starts with everybody who said so before.
      const made = await admin.post("/api/groups", { data: { name: `New ${stamp}`, source: "oidc", externalId: "a", memberIds: [(await person(DEVELOPER)).id] } });
      const { id } = (await made.json()) as { id: string };
      groups.push(id);
      expect((await prisma.groupMember.findMany({ where: { groupId: id } })).map((m) => m.userId)).toEqual([p.id]);
      await admin.patch(`/api/groups/${id}`, { data: { memberIds: [] } });
      expect(await prisma.groupMember.count({ where: { groupId: id } })).toBe(1);
      // Turned off, nothing of it is kept.
      expect((await admin.patch("/api/settings/sign-in/oidc", { data: { groupSync: false } })).ok()).toBe(true);
      expect((await prisma.oAuthIdentity.findFirstOrThrow({ where: { userId: p.id } })).groups).toEqual([]);
    } finally {
      await provider.stop();
    }
  });
});
