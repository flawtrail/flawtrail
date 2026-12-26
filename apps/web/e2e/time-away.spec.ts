import { request as outside, type APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { storageFor } from "./env";
import { apiAs } from "./helpers";
import { installBundled, installFile, pluginFile, remove, run } from "./plugin-helpers";

// When people are on holiday, at a conference or in training: off until an
// administrator turns it on, without a place for reasons, and something plans go
// by. Added by people, or by a plugin from another system.

interface Away { id: string; kind: string; name: string; start: string; end: string; from: string | null }
interface Plan { away: { personId: string; kind: string; name: string; start: string; end: string }[]; people: { id: string; name: string }[] }

let admin: APIRequestContext, tester: APIRequestContext, consultant: APIRequestContext, owner: APIRequestContext;
let jonas: string, filesWere: boolean;

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const turn = async (timeAway: boolean) => expect((await admin.patch("/api/settings", { data: { timeAway } })).ok()).toBe(true);
const list = async (api: APIRequestContext, person?: string) => (await (await api.get("/api/away", { params: person ? { person } : {} })).json()) as { offered: boolean; items: Away[] };
const plan = async (api: APIRequestContext) => (await (await api.get("/api/planning")).json()) as Plan;
/** When Jonas is away, for whoever asks. */
const planned = async (api: APIRequestContext) => (await plan(api)).away.filter((a) => a.personId === jonas);
const add = (api: APIRequestContext, start: string, end: string, more = {}) => api.post("/api/away", { data: { kind: "holiday", start, end, ...more } });
const days = (items: { start: string; end: string }[]) => items.map((a) => `${a.start}/${a.end}`);
async function clear() {
  await turn(true);
  for (const who of [jonas, undefined]) for (const a of (await list(admin, who)).items) if (!a.from) await admin.delete(`/api/away/${a.id}`);
}

test.beforeAll(async ({ playwright }) => {
  const { baseURL } = test.info().project.use;
  [admin, tester, consultant, owner] = await Promise.all((["admin", "tester", "consultant", "owner"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  jonas = (await plan(admin)).people.find((p) => p.name === "Jonas Berg")!.id;
  filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
});
test.beforeEach(clear);
test.afterAll(async () => {
  await clear();
  await turn(false);
  await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  await Promise.all([admin, tester, consultant, owner].map((c) => c.dispose()));
});

test("nobody is away until it is turned on, and turning it off hides it", async ({ isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  await turn(false);
  expect(await list(tester)).toEqual({ offered: false, items: [] });
  expect((await add(tester, day(5), day(9))).status()).toBe(409);
  await turn(true);
  expect((await add(tester, day(5), day(9))).ok()).toBe(true);
  expect(days(await planned(admin))).toEqual([`${day(5)}/${day(9)}`]);
  await turn(false);
  expect((await plan(admin)).away).toEqual([]);
  expect(await list(admin, jonas)).toEqual({ offered: false, items: [] });
});

test("a holiday is a time ahead, once, and without a reason", async ({ isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  // A reason is about somebody's health sooner or later. There is no place for one.
  expect((await add(tester, day(5), day(9), { reason: "Surgery", note: "Surgery" })).ok()).toBe(true);
  const { items } = await list(tester);
  expect(items).toEqual([{ id: expect.any(String), kind: "holiday", name: "", start: day(5), end: day(9), from: null }]);
  for (const more of [{ name: "Surgery" }, { kind: "sick" }, { kind: "conference", name: "x".repeat(61) }]) expect((await add(tester, day(20), day(21), more)).status(), JSON.stringify(more)).toBe(400);
  for (const [start, end, status] of [[day(20), day(19), 400], [day(-9), day(-4), 400], [day(20), day(20 + 366), 400], [day(9), day(12), 409], ["soon", day(9), 400]] as const) expect((await add(tester, start, end)).status(), `${start} ${end}`).toBe(status);
  expect((await add(tester, day(10), day(10))).ok()).toBe(true);
  // A conference in the middle of a holiday, and another in the same week.
  for (const name of ["Black Hat", "DEF CON"]) expect((await add(tester, day(6), day(8), { kind: "conference", name })).ok()).toBe(true);
  expect((await planned(admin)).map((a) => `${a.kind} ${a.name} ${a.start}/${a.end}`).sort()).toEqual([`conference Black Hat ${day(6)}/${day(8)}`, `conference DEF CON ${day(6)}/${day(8)}`, `holiday  ${day(5)}/${day(10)}`]);
  // What happened stays in the audit log; when somebody was away doesn't.
  const log = await (await admin.get("/api/activity")).text();
  expect(log).toContain("updated_time_away");
  expect(log).not.toContain(day(5));
  expect(log).not.toMatch(/Surgery|DEF CON/);
});

test("people change when they are away themselves, administrators for everyone, and only who plans with somebody sees them", async ({ isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  expect((await add(admin, day(5), day(9), { person: jonas })).ok()).toBe(true);
  const [holiday] = (await list(tester)).items;
  for (const api of [consultant, owner]) {
    expect((await api.get("/api/away", { params: { person: jonas } })).status()).toBe(403);
    expect((await add(api, day(15), day(19), { person: jonas })).status()).toBe(403);
    expect((await api.delete(`/api/away/${holiday!.id}`)).status()).toBe(403);
    expect((await plan(api)).away).toEqual([]);
  }
  // Nobody books a system owner for a test.
  expect((await list(owner)).offered).toBe(false);
  expect((await add(owner, day(15), day(19))).status()).toBe(409);
  expect((await tester.delete(`/api/away/${holiday!.id}`)).ok()).toBe(true);
  expect((await tester.delete(`/api/away/${holiday!.id}`)).status()).toBe(404);
});

test("a plugin keeps time away up to date from another system, next to what people add themselves", async ({ isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  const id = "e2e-hr";
  const { users } = (await (await admin.get("/api/users")).json()) as { users: { email: string; name: string; role: { key: string } }[] };
  const email = users.find((u) => u.name === "Jonas Berg")!.email;
  const systemOwner = users.find((u) => u.role.key === "system_owner")!.email;
  const file = pluginFile(
    { id, name: "Our HR system", permissions: ["write:away"], calls: ["sync", "read"], hooks: [{ id: "changed", label: "Something changed", help: "", methods: ["POST"] }], views: [{ id: "main", title: "Main", place: "sidebar", audience: "everyone" }] },
    `{
      calls: { sync: async ({ input }, s) => { try { return await s.people.syncAway(input); } catch (e) { return { code: e.code, message: e.message }; } }, read: async (i, s) => { try { return await s.people.away(); } catch (e) { return { code: e.code }; } } },
      hooks: { changed: async ({ body }, s) => ({ status: 200, type: "application/json", body: JSON.stringify(await s.people.syncAway(JSON.parse(body))) }) },
    }`,
    { main: { html: "<p>hi</p>", css: "", script: "" } },
  );
  await remove(admin, id);
  await installFile(admin, file);
  const send = async (api: APIRequestContext, input: unknown) => (await run(api, id, { name: "sync", input })).body.value;
  const away = (who: string, ...days: [string, string][]) => ({ email: who, away: days.map(([startDate, endDate]) => ({ kind: "holiday", startDate, endDate })) });
  try {
    await turn(false);
    expect(await send(admin, [away(email, [day(5), day(9)])])).toMatchObject({ code: "conflict", message: /turned off/ });
    await turn(true);

    // Addresses are the same in any case; whoever doesn't work here or isn't booked for tests is left out.
    expect(await send(admin, [away(email.toUpperCase(), [day(5), day(7)], [day(8), day(9)], [day(-90), day(-80)]), away("nobody@example.com", [day(5), day(9)]), away(systemOwner, [day(5), day(9)])])).toEqual({ changed: 1, skipped: ["nobody@example.com", systemOwner] });
    const { items } = await list(tester);
    expect(items).toEqual([{ id: expect.any(String), kind: "holiday", name: "", start: day(5), end: day(9), from: "Our HR system" }]);
    expect(await send(admin, [away(email, [day(5), day(9)])])).toEqual({ changed: 0, skipped: [] });
    expect((await tester.delete(`/api/away/${items[0]!.id}`)).status()).toBe(409);

    // Not for just anybody to start, not without the permission to read, and never with sick leave or a reason.
    expect(await send(tester, [away(email)])).toMatchObject({ code: "forbidden" });
    expect((await run(admin, id, { name: "read" })).body.value).toEqual({ code: "forbidden" });
    for (const more of [{ kind: "sick" }, { kind: "holiday", reason: "Surgery" }, { kind: "holiday", name: "Surgery" }]) expect(await send(admin, [{ email, away: [{ startDate: day(5), endDate: day(9), ...more }] }]), JSON.stringify(more)).toMatchObject({ code: "invalid" });
    expect(await send(admin, [away(email, [day(9), day(5)])])).toMatchObject({ code: "invalid" });
    expect(await send(admin, [away(email), away(email.toUpperCase())])).toMatchObject({ code: "invalid" });
    expect(days((await list(tester)).items)).toEqual([`${day(5)}/${day(9)}`]);

    // The other system says so itself, with nobody signed in. What Jonas added stays, and the two become one on the plan.
    expect((await add(tester, day(21), day(23))).ok()).toBe(true);
    const { hooks } = await (await admin.get(`/api/plugins/${id}`)).json();
    const other = await outside.newContext({ baseURL: test.info().project.use.baseURL! });
    const told = await other.post(new URL(hooks[0].address).pathname, { data: JSON.stringify([away(email, [day(20), day(22)])]), headers: { "content-type": "application/json" } });
    expect(await told.json()).toEqual({ changed: 1, skipped: [] });
    await other.dispose();
    expect((await list(tester)).items.map((a) => `${a.start}/${a.end} ${a.from}`)).toEqual([`${day(20)}/${day(22)} Our HR system`, `${day(21)}/${day(23)} null`]);
    expect(days(await planned(admin))).toEqual([`${day(20)}/${day(23)}`]);

    // Nothing keeps them right without it.
    await remove(admin, id);
    expect(days((await list(tester)).items)).toEqual([`${day(21)}/${day(23)}`]);
  } finally {
    await remove(admin, id);
  }
});

test("an administrator turns time away on, and adds a conference for somebody", async ({ page }) => {
  await turn(false);
  await page.goto("/settings");
  // The box itself is out of sight, under what is drawn for it.
  await page.getByRole("checkbox", { name: "People can add when they are away" }).press("Space");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await list(admin, jonas)).offered).toBe(true);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "People can add when they are away" })).toBeChecked();

  await page.goto("/settings/people");
  await page.getByRole("row", { name: /Jonas Berg/ }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Jonas Berg" });
  await expect(sheet.getByText("Nothing added.")).toBeVisible();
  await sheet.getByRole("combobox", { name: "Kind" }).click();
  await page.getByRole("option", { name: "Conference" }).click();
  await sheet.getByRole("textbox", { name: "Which one" }).fill("DEF CON");
  await sheet.getByRole("button", { name: /Days away/ }).click();
  const calendar = page.getByRole("dialog", { name: "Days away" });
  await calendar.getByLabel("Start date").fill(day(5));
  await calendar.getByLabel("End date").fill(day(9));
  await calendar.getByRole("button", { name: "Apply" }).click();
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.getByRole("list", { name: "When Jonas Berg is away" }).getByRole("listitem")).toContainText("DEF CON");
  expect((await list(tester)).items).toMatchObject([{ kind: "conference", name: "DEF CON", start: day(5), end: day(9) }]);
});

test("people find it in the menu under their name, and an administrator turns it on there", async ({ page, browser, isMobile }) => {
  await turn(false);
  const menu = async (p: typeof page, role: string) => {
    await p.locator("html[data-hydrated]").waitFor({ state: "attached" });
    if (isMobile) await p.getByRole("button", { name: "Open navigation" }).click();
    await p.getByRole("navigation", { name: "Main" }).getByRole("button", { name: new RegExp(`${role}$`) }).click();
  };
  const context = await browser.newContext({ storageState: storageFor("tester") });
  try {
    // Off, there is nothing in it for somebody who can't turn it on.
    const theirs = await context.newPage();
    await theirs.goto("/");
    await menu(theirs, "Pentester");
    await expect(theirs.getByRole("menuitem", { name: "Account and sessions" })).toBeVisible();
    await expect(theirs.getByRole("menuitem", { name: "Time away" })).toHaveCount(0);

    await page.goto("/");
    await menu(page, "Admin");
    await page.getByRole("menuitem", { name: "Time away" }).click();
    const dialog = page.getByRole("dialog", { name: "Time away" });
    await dialog.getByRole("button", { name: "Turn it on" }).click();
    await expect(dialog.getByText("Nothing added.")).toBeVisible();
    await dialog.getByRole("button", { name: /Days away/ }).click();
    const calendar = page.getByRole("dialog", { name: "Days away" });
    await calendar.getByLabel("Start date").fill(day(12));
    await calendar.getByLabel("End date").fill(day(15));
    await calendar.getByRole("button", { name: "Apply" }).click();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog.getByRole("list", { name: "When you are away" }).getByRole("listitem")).toContainText("Holiday");

    // On their own page too, which follows what happens in the window.
    const me = (await (await admin.get("/api/auth/me")).json()).user.id as string;
    await page.goto(`/people/${me}`);
    const away = page.getByRole("region", { name: "Away" });
    await expect(away.getByRole("listitem")).toContainText("Holiday");
    await away.getByRole("button", { name: "Change" }).click();
    await dialog.getByRole("button", { name: /^Remove Holiday/ }).click();
    await expect(dialog.getByText("Nothing added.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(away.getByRole("listitem")).toHaveCount(0);
    await expect(away.getByRole("button", { name: "Add time away" })).toBeVisible();

    // Everybody who tests has it now.
    await theirs.reload();
    await menu(theirs, "Pentester");
    await theirs.getByRole("menuitem", { name: "Time away" }).click();
    await expect(theirs.getByRole("dialog", { name: "Time away" }).getByText("Nothing added.")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("the plan and the calendar show who is away", async ({ page, isMobile }) => {
  await remove(admin, "planner");
  await installBundled(admin, "planner");
  expect((await add(tester, day(5), day(9), { kind: "conference", name: "DEF CON" })).ok()).toBe(true);
  const made: string[] = [];
  const make = async (title: string, startDate?: string, endDate?: string) => {
    const e = (await (await admin.post("/api/engagements", { data: { title, type: "web_app", systemIds: [], startDate, endDate } })).json()) as { id: string; code: string };
    made.push(e.id);
    return e;
  };
  try {
    const during = await make("During a conference (e2e)", day(8), day(14));
    await make("Dates to choose (e2e)");
    await page.goto("/plugins/planner/planning");
    const box = page.frameLocator("iframe");
    const row = isMobile ? box.locator("section").filter({ has: box.getByRole("heading", { name: "Jonas Berg" }) }) : box.getByRole("row").filter({ has: box.getByRole("rowheader", { name: "Jonas Berg, Pentester" }) });
    await expect(row.getByText(/^DEF CON/).first()).toBeVisible();
    await expect(row.getByText(/^At DEF CON/)).toHaveCount(0);

    // Assigning Jonas: whoever plans is told before, and can still do it.
    const dialog = page.getByRole("dialog", { name: /^Assign/ });
    await row.getByRole("button", { name: /^Assign Jonas Berg/ }).click();
    await dialog.getByRole("combobox", { name: "Engagement" }).click();
    await page.getByRole("option", { name: /During a conference \(e2e\)/ }).click();
    await expect(dialog.getByText(/^At DEF CON \(/)).toBeVisible();
    await dialog.getByRole("button", { name: /Testing window/ }).click();
    const calendar = page.getByRole("dialog", { name: "Testing window" });
    await expect(calendar.getByRole("listitem").filter({ hasText: "Jonas Berg is at DEF CON" })).toBeVisible();
    await calendar.getByRole("button", { name: "Cancel" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    // On a phone both are one tap away.
    if (isMobile) for (const b of [row.getByText(/^\d+ warnings?$/), box.getByRole("button", { name: /^Needs attention: / })]) await b.click();
    await expect(row.getByText(new RegExp(`^At DEF CON .*, during ${during.code}`)).first()).toBeVisible();
    await expect(isMobile ? box.getByRole("heading", { name: /booked while away$/ }) : box.getByRole("button", { name: /booked while away$/ })).toBeVisible();

    // Whoever looks adds their own from here, and it is on the plan at once.
    await box.getByRole("button", { name: "Time away" }).click();
    const own = page.getByRole("dialog", { name: "Time away" });
    await own.getByRole("button", { name: /Days away/ }).click();
    const days = page.getByRole("dialog", { name: "Days away" });
    await days.getByLabel("Start date").fill(day(8));
    await days.getByLabel("End date").fill(day(9));
    await days.getByRole("button", { name: "Apply" }).click();
    await own.getByRole("button", { name: "Add", exact: true }).click();
    await expect(own.getByRole("listitem")).toContainText("Holiday");
    await page.keyboard.press("Escape");
    // The administrator leads the test on those days, as whoever made it.
    const lead = isMobile ? box.locator("section").filter({ has: box.getByRole("heading", { name: "Admin", exact: true }) }) : box.getByRole("row").filter({ has: box.getByRole("rowheader", { name: /^Admin,/ }) });
    await expect(lead.getByText(/^Holiday/).first()).toBeVisible();
  } finally {
    for (const id of made) await admin.delete(`/api/engagements/${id}`);
    await remove(admin, "planner");
  }
});
