import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { layoutCookie, pluginWidget, WIDGET_IDS, type DashboardLayout, type WidgetId } from "@flawtrail/core";
import { seedAdmin, storageFor } from "./env";
import { expectUsable } from "./accessible";
import { test, expect, expectNoHorizontalOverflow } from "./fixtures";
import { apiAs } from "./helpers";
import { installFile, pluginFile, remove, run } from "./plugin-helpers";

// The home page as somebody makes it: the standard view until they do, widgets
// they add, move and take away, and never one with what they may not see.

type Home = { layout: DashboardLayout; standard: DashboardLayout; offered: WidgetId[]; widgets: Partial<Record<WidgetId, unknown>> };
const ALL = `/api/home?widgets=${WIDGET_IDS.join()}`;
const home = async (api: APIRequestContext) => (await (await api.get("/api/home")).json()) as Home;
const keep = async (api: APIRequestContext, layout: unknown) => expect((await api.put("/api/home/layout", { data: { layout } })).ok()).toBe(true);
const ids = ({ main, side }: DashboardLayout) => [main.map((w) => w.id), side.map((w) => w.id)];

const column = (page: Page, name: "main" | "side") => page.locator(`[data-column="${name}"] [data-widget]`).evaluateAll((all) => all.map((w) => (w as HTMLElement).dataset.widget));
const widget = (page: Page, id: WidgetId) => page.locator(`[data-widget="${id}"]`);
const press = (page: Page, id: WidgetId, what: string) => widget(page, id).locator(`[data-do="${what}"]`).click();
async function edit(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Edit your dashboard" })).toBeVisible();
}
async function add(page: Page, ...names: string[]) {
  await page.getByRole("button", { name: "Add widgets" }).click();
  const gallery = page.getByRole("dialog", { name: "Add widgets" });
  for (const name of names) {
    await gallery.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await expect(gallery.getByRole("button", { name: new RegExp(`^${name}.*Added$`) })).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await expect(gallery).toBeHidden();
}
const done = async (page: Page) => {
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Good");
};

test.describe("arranging it", () => {
  let api: APIRequestContext;
  test.use({ storageState: storageFor("tester") });
  test.beforeEach(async ({ playwright, baseURL }) => {
    api = await apiAs(playwright, baseURL!, "tester");
    await keep(api, null);
  });
  test.afterEach(async () => {
    await keep(api, null);
    await api.dispose();
  });

  test("everybody starts with the standard view", async ({ page }) => {
    const { layout, standard, widgets } = await home(api);
    expect(layout).toEqual(standard);
    expect(Object.keys(widgets).sort()).toEqual(ids(layout).flat().sort());
    await page.goto("/");
    expect([await column(page, "main"), await column(page, "side")]).toEqual(ids(standard));
    for (const title of ["Waiting for you", "Your engagements", "Open findings", "Latest activity"]) await expect(page.getByRole("heading", { name: title })).toBeVisible();
  });

  test("widgets are added, moved and taken away, and are still so tomorrow", async ({ page }, { project }) => {
    await edit(page);
    await add(page, "Findings per month", "Time to fix", "Coming weeks");
    await press(page, "months", "up");
    await press(page, "engagements", "remove");
    if (project.name === "desktop") {
      // As wide as the column, half of it, or in the other one.
      await press(page, "fixes", "half");
      await press(page, "weeks", "half");
      const [a, b] = [await widget(page, "fixes").boundingBox(), await widget(page, "weeks").boundingBox()];
      expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
      expect(b!.x).toBeGreaterThan(a!.x + a!.width);
      await press(page, "activity", "aside");
    }
    const [main, side] = [await column(page, "main"), await column(page, "side")];
    expect(main).toEqual(project.name === "desktop" ? ["activity", "queue", "months", "fixes", "weeks"] : ["queue", "months", "fixes", "weeks"]);
    await expectNoHorizontalOverflow(page);
    await done(page);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeFocused();
    await expect(page.getByRole("heading", { name: "Findings per month" })).toBeVisible();
    // Rendered on the server, so it is there before any script runs.
    const html = await (await page.request.get("/")).text();
    expect(html).toContain("Time to fix");
    expect(html).not.toContain("Your engagements");
    await page.reload();
    expect([await column(page, "main"), await column(page, "side")]).toEqual([main, side]);
    await expectNoHorizontalOverflow(page);
  });

  test("the keyboard moves one, and the focus goes along", async ({ page }) => {
    await edit(page);
    const grab = widget(page, "queue").locator('[data-do="grab"]');
    await grab.focus();
    await page.keyboard.press("ArrowDown");
    expect(await column(page, "main")).toEqual(["engagements", "queue"]);
    await expect(grab).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Waiting for you: 2 of 2 in the wide column" })).toBeAttached();
    await page.keyboard.press("ArrowDown");
    expect(await column(page, "side")).toEqual(["queue", "posture", "assetChanges", "activity"]);
    await expect(grab).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    expect(await column(page, "main")).toEqual(["queue", "engagements"]);
  });

  test("one is dragged to where the line is, and Escape lets go of it", async ({ page }) => {
    await edit(page);
    const middle = async (l: Locator) => {
      const b = (await l.boundingBox())!;
      return [b.x + b.width / 2, b.y + b.height / 2] as const;
    };
    const lift = async (id: WidgetId) => {
      await widget(page, id).locator('[data-do="grab"]').hover();
      await page.mouse.down();
    };
    const [x, y] = await middle(widget(page, "queue"));
    await lift("engagements");
    await page.mouse.move(x, y - 90, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await column(page, "main")).toEqual(["queue", "engagements"]);
    await lift("engagements");
    await page.mouse.move(x, y - 90, { steps: 6 });
    await page.mouse.up();
    expect(await column(page, "main")).toEqual(["engagements", "queue"]);
    // Into the other column, which is further down on a phone.
    await widget(page, "posture").scrollIntoViewIfNeeded();
    await lift("activity");
    const [px, py] = await middle(widget(page, "posture"));
    await page.mouse.move(px, py - 60, { steps: 6 });
    await page.mouse.up();
    expect(await column(page, "side")).toEqual(["activity", "posture", "assetChanges"]);
  });

  test("Cancel forgets it, and the standard view comes back with one press", async ({ page }) => {
    const { standard } = await home(api);
    await edit(page);
    await press(page, "queue", "remove");
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(await column(page, "main")).toEqual(ids(standard)[0]);

    await keep(api, { main: [{ id: "worst" }], side: [] });
    await edit(page);
    await page.getByRole("button", { name: "Reset to default" }).click();
    expect([await column(page, "main"), await column(page, "side")]).toEqual(ids(standard));
    // What came back is filled in too, though only to look at for now.
    await expect(widget(page, "queue").getByRole("heading", { name: "Waiting for you", includeHidden: true })).toBeAttached();
    await done(page);
    expect((await home(api)).layout).toEqual(standard);
    // Without any widget there is nothing to keep.
    await edit(page);
    for (const id of ids(standard).flat()) await press(page, id, "remove");
    await expect(page.getByRole("button", { name: "Done" })).toBeDisabled();
  });

  test("what changed in the asset inventory is there from the start, and its other widgets lead to its lists", async ({ page }) => {
    await page.goto("/");
    const changed = page.getByRole("region", { name: "Recently changed assets" });
    const first = changed.getByRole("listitem").first().getByRole("link");
    const { assetChanges } = (await home(api)).widgets as { assetChanges: { asset: { id: string; key: string } }[] };
    await expect(first).toContainText(assetChanges[0]!.asset.key);
    await expect(first).toHaveAttribute("href", `/inventory/${assetChanges[0]!.asset.id}?tab=history`);
    // One asset is one line, however much happened to it.
    expect(new Set(assetChanges.map((c) => c.asset.id)).size).toBe(assetChanges.length);

    await edit(page);
    await page.getByRole("button", { name: "Add widgets" }).click();
    const group = page.getByRole("dialog", { name: "Add widgets" }).getByRole("region", { name: "Asset inventory" });
    await expect(group.getByRole("button", { name: /^Recently changed assets.*Added$/ })).toBeDisabled();
    // Answering suggestions is not for them.
    await expect(group.getByRole("button", { name: /^Suggestions to review/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await add(page, "New assets", "Internet exposed", "Certificates expiring");
    await done(page);
    expect((await column(page, "side")).slice(-3)).toEqual(["newAssets", "exposed", "certificates"]);
    for (const name of ["New assets", "Internet exposed", "Certificates expiring"]) await expect(page.getByRole("region", { name }).getByRole("link").first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectUsable(page, "the widgets of the asset inventory");
    await page.getByRole("region", { name: "Internet exposed" }).getByRole("listitem").filter({ hasText: "Aster AS" }).getByRole("link").click();
    await expect(page).toHaveURL(/\/inventory\?.*exposure=exposed/);
    await expect(page.getByRole("heading", { level: 1, name: "Aster AS" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Exposure\s+is\s+Internet exposed/ })).toBeVisible();
  });

  test("a widget whose content is slow is filled in after Done", async ({ page }) => {
    await edit(page);
    // The answer for the new one never comes, as when the connection drops.
    await page.route("**/api/home?widgets=*", (route) => route.abort());
    await add(page, "Latest reports");
    await done(page);
    await expect(widget(page, "reports").getByRole("link").first()).toBeVisible();
  });

  test("a note is kept while it is written", async ({ page }) => {
    await keep(api, { main: [{ id: "queue" }], side: [{ id: "note" }] });
    const text = `Ask for a second account ${Date.now()}`;
    await page.goto("/");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/home/note") && r.ok());
    await page.getByRole("textbox", { name: "Note" }).fill(text);
    // Straight on to something else, before it is saved: it is still there.
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("textbox", { name: "Note" })).toHaveValue(text);
    await saved;
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Note" })).toHaveValue(text);
    expect((await api.put("/api/home/note", { data: { note: "" } })).ok()).toBe(true);
  });

  test("a layout is read with care", async () => {
    await keep(api, { main: [{ id: "gone" }, { id: "months" }, { id: "months" }], side: [{ id: "posture", half: true }] });
    expect((await home(api)).layout).toEqual({ main: [{ id: "months" }], side: [{ id: "posture" }] });
    for (const layout of [{ main: [] }, "x", { main: Array.from({ length: 51 }, () => ({ id: "months" })), side: [] }]) expect((await api.put("/api/home/layout", { data: { layout } })).status()).toBe(400);
    expect((await api.put("/api/home/note", { data: { note: "x".repeat(4001) } })).status()).toBe(400);
  });
});

/** Somebody of the example data whom the other tests don't play. */
async function signedIn(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, email: string) {
  const api = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL } });
  expect((await api.post("/api/auth/login", { data: { email, password: seedAdmin().password } })).ok()).toBe(true);
  return api;
}

test("nobody gets a widget that isn't for them, by asking or by keeping it", async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, "The server answers a phone the same.");
  const TEAM = ["queue", "agents", "inbox", "retests", "engagements", "weeks", "workload", "away"];
  const NUMBERS = ["posture", "due", "months", "fixes", "worst", "risks"];
  const ASSETS = ["assetChanges", "newAssets", "exposed", "certificates", "assetReview"];
  const never: [string, APIRequestContext, string[]][] = [
    ["owner", await apiAs(playwright, baseURL!, "owner"), [...TEAM, ...NUMBERS, ...ASSETS]],
    ["consultant", await apiAs(playwright, baseURL!, "consultant"), ["inbox", "workload", "away", ...NUMBERS, ...ASSETS]],
    ["customer", await signedIn(playwright, baseURL!, "kari.vik@fjellnett.example"), [...TEAM, ...ASSETS]],
    ["viewer", await signedIn(playwright, baseURL!, "ole.strand@nordlys.example"), [...TEAM, ...ASSETS]],
  ];
  for (const [who, api, not] of never) {
    const { widgets } = (await (await api.get(ALL)).json()) as Home;
    for (const id of not) expect(Object.keys(widgets), who).not.toContain(id);
    await keep(api, { main: not.map((id) => ({ id })), side: [{ id: "reports" }] });
    const kept = await home(api);
    await keep(api, null);
    expect(kept.layout, who).toEqual({ main: [], side: [{ id: "reports" }] });
    expect(Object.keys(kept.widgets), who).toEqual(["reports"]);
    await api.dispose();
  }
});

test("the latest activity of somebody who sees everything is about the work", async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, "The server answers a phone the same.");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { widgets } = await (await admin.get("/api/home?widgets=activity")).json();
  await admin.dispose();
  expect(widgets.activity.length).toBeGreaterThan(5);
  expect(widgets.activity.some((e: { engagement: unknown }) => e.engagement)).toBe(true);
  expect(widgets.activity.map((e: { action: string }) => e.action)).not.toContain("signed_in");
});

test.describe("widgets of plugins", () => {
  const id = "e2e-widgets";
  const [news, team] = [pluginWidget(id, "news"), pluginWidget(id, "team")];
  let admin: APIRequestContext;
  let filesWere = false;
  test.beforeAll(async ({ playwright, baseURL }) => {
    admin = await apiAs(playwright, baseURL!, "admin");
    filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
    await admin.patch("/api/plugins/policy", { data: { files: true } });
    await installFile(
      admin,
      pluginFile(
        {
          id,
          name: "House news",
          permissions: ["read:findings"],
          actions: [{ id: "again", label: "Count again", icon: "refresh-cw" }],
          widgets: [
            { id: "news", title: "Open here", about: "How much is open where you can see it.", audience: "everyone" },
            { id: "team", title: "For the team", about: "Not for owners.", column: "main" },
            { id: "quiet", title: "Quiet", about: "Nothing now." },
            { id: "broken", title: "Broken", about: "Always fails." },
          ],
        },
        `{
          actions: { again: async (i, s) => { await s.storage.set("pressed", true); return { message: "Counted" }; } },
          widgets: {
            news: async (i, s) => {
              let open = 0, after;
              do { const p = await s.findings.list({ status: ["open"], limit: 200, after }); open += p.items.length; after = p.next; } while (after);
              const pressed = await s.storage.get("pressed");
              return { href: "/findings", actions: ["again"], blocks: [{ type: "numbers", items: [{ value: open, label: pressed ? "counted again" : "open" }] }, { type: "bars", of: 10, items: [{ label: "<b>raw</b>", value: 4, text: "4 of 10" }] }] };
            },
            team: () => ({ blocks: [{ type: "text", text: "Only for testers" }] }),
            quiet: () => null,
            broken: () => { throw new Error("The other system said no."); },
          },
        }`,
      ),
    );
  });
  test.afterAll(async () => {
    await remove(admin, id);
    await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
    await admin.dispose();
  });

  test.describe("for a tester", () => {
    test.use({ storageState: storageFor("tester") });

    test("are added like the others, and draw themselves", async ({ page, playwright, baseURL }) => {
      const api = await apiAs(playwright, baseURL!, "tester");
      await keep(api, null);
      try {
        // Nobody's page changes because a plugin was installed.
        const { standard, offered } = await home(api);
        expect(offered).toEqual(expect.arrayContaining([news, team]));
        expect(ids(standard).flat()).not.toContain(news);

        await edit(page);
        await add(page, "Open here", "Quiet", "Broken");
        await done(page);
        const card = page.getByRole("region", { name: "Open here" });
        await expect(card.getByText("<b>raw</b>")).toBeVisible();
        await expect(card.getByText("4 of 10")).toBeVisible();
        await expect(card.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/findings");
        await expect(page.getByRole("region", { name: "Quiet" }).getByText("Nothing to show.")).toBeVisible();
        const broken = page.getByRole("region", { name: "Broken" });
        await expect(broken.getByText("The other system said no.")).toBeVisible();
        await expect(broken.getByRole("button", { name: "Try again" })).toBeVisible();
        await card.getByRole("button", { name: "Count again" }).click();
        await expect(card.getByText("counted again")).toBeVisible();
        expect(await column(page, "side")).toEqual(["posture", "assetChanges", "activity", news, pluginWidget(id, "quiet"), pluginWidget(id, "broken")]);
        await expectNoHorizontalOverflow(page);

        // What it showed is there at once after another page.
        await page.getByRole("region", { name: "Open here" }).getByRole("link", { name: "View all" }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Findings" })).toBeVisible();
        await page.route("**/api/plugins/*/run", (route) => route.abort());
        await page.goBack();
        await expect(card.getByText("4 of 10")).toBeVisible();
      } finally {
        await keep(api, null);
        await api.dispose();
      }
    });
  });

  test("count only what the person looking sees, and stay away from who they aren't for", async ({ playwright, baseURL, isMobile }) => {
    test.skip(isMobile, "The server answers a phone the same.");
    const owner = await apiAs(playwright, baseURL!, "owner");
    const value = async (api: APIRequestContext) => (await run(api, id, { kind: "widget", name: "news" })).body.blocks[0].items[0].value as number;
    const own = ((await (await owner.get("/api/findings?limit=200")).json()) as { items: { status: string }[] }).items.filter((f) => f.status === "open").length;
    expect(await value(owner)).toBe(own);
    expect(await value(admin)).toBeGreaterThan(own);

    const { offered } = await home(owner);
    expect(offered).toContain(news);
    expect(offered).not.toContain(team);
    expect((await run(owner, id, { kind: "widget", name: "team" })).status).toBe(404);
    await keep(owner, { main: [{ id: team }, { id: "plugin:gone/away" }], side: [{ id: news }] });
    expect((await home(owner)).layout).toEqual({ main: [], side: [{ id: news }] });
    await keep(owner, null);
    // Not as a panel, not on a finding, and none that it doesn't have.
    const finding = ((await (await owner.get("/api/findings?limit=1")).json()) as { items: { id: string }[] }).items[0]!.id;
    expect((await run(admin, id, { kind: "widget", name: "news", findingId: finding })).status).toBe(404);
    expect((await run(admin, id, { kind: "panel", name: "news" })).status).toBe(404);
    expect((await run(admin, id, { kind: "widget", name: "other" })).status).toBe(404);
    await owner.dispose();
  });
});

test("only a demo takes the layout from a cookie", async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, "The server answers a phone the same.");
  const api = await apiAs(playwright, baseURL!, "owner");
  const me = (await (await api.get("/api/auth/me")).json()) as { user: { id: string } };
  const cookie = `${layoutCookie(me.user.id)}=${encodeURIComponent(JSON.stringify({ main: [{ id: "reports" }], side: [] }))}`;
  const session = (await api.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const { layout, standard } = (await (await api.get("/api/home", { headers: { cookie: `${session}; ${cookie}` } })).json()) as Home;
  expect(layout).toEqual(standard);
  await api.dispose();
});

test.describe("in a demo", () => {
  const DEMO = process.env.E2E_DEMO_URL;
  test.skip(!DEMO, "needs a public demo, in E2E_DEMO_URL (demo.spec.ts)");
  test.use({ baseURL: DEMO, storageState: { cookies: [], origins: [] } });

  test("a visitor starts with what waits for them, then what agents found, and what they change is theirs alone", async ({ page, browser }) => {
    const enter = async (visitor: Page) => {
      await visitor.goto(`${DEMO}/login`);
      await visitor.getByRole("button", { name: /^Security lead/ }).click();
      await expect(visitor.getByRole("heading", { name: "Findings from agents" })).toBeVisible();
    };
    await enter(page);
    expect((await column(page, "main")).slice(0, 2)).toEqual(["queue", "agents"]);
    const sent: string[] = [];
    page.on("request", (r) => r.method() !== "GET" && r.url().includes("/api/home") && sent.push(r.url()));
    await edit(page);
    await add(page, "Findings per month");
    await press(page, "queue", "remove");
    await done(page);
    expect(sent).toEqual([]);
    await page.reload();
    const mine = await column(page, "main");
    expect(mine).toContain("months");
    expect(mine).not.toContain("queue");
    // Their own server-rendered page has it, and somebody else is the same person without it.
    expect(await (await page.request.get("/")).text()).toContain("Findings per month");
    const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const visitor = await other.newPage();
    await enter(visitor);
    expect(await column(visitor, "main")).toContain("queue");
    await other.close();
  });
});
