import { createServer } from "node:http";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { installBundled, installFile, pluginFile, remove } from "./plugin-helpers";

// Plugins as people meet them: installing, settings, and what they add to
// findings, engagements and the sidebar.

let admin: APIRequestContext;
let filesWere = false;
/** A plugin's own icon. Somebody else's SVG is only ever shown like this. */
const OWN_ICON = 'img[src^="data:image/svg+xml;base64,"]';
test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  filesWere = (await (await admin.get("/api/plugins")).json()).policy.files;
  await admin.patch("/api/plugins/policy", { data: { files: true } });
});
test.afterAll(async () => {
  await admin.patch("/api/plugins/policy", { data: { files: filesWere } });
  await admin.dispose();
});

test("an administrator installs a plugin, fills it in and removes it", async ({ page }) => {
  await remove(admin, "example");
  await page.goto("/settings/plugins?tab=browse");
  await page.getByRole("button", { name: "View Example" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Permissions" })).toBeVisible();
  await expect(dialog.getByText("the address you fill in under “Test address”")).toBeVisible();
  await expect(dialog.getByText("Official")).toBeVisible();
  await expect.poll(() => dialog.locator(OWN_ICON).evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  await dialog.getByRole("button", { name: "Allow and install" }).click();
  await expect(page.getByText("Example is installed")).toBeVisible();
  try {
    await expect(page.getByRole("row", { name: /Example/ }).locator(OWN_ICON)).toBeVisible();
    await page.getByRole("row", { name: /Example/ }).click();
    await expect(page.getByRole("heading", { name: "Example", level: 1 })).toBeVisible();
    await page.getByLabel("Greeting").fill("Good day");
    await page.getByLabel("Token for the test address").fill("a-token-1234");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Token for the test address" })).toHaveAttribute("placeholder", /Stored/);
    await expect(page.locator("body")).not.toContainText("a-token-1234");
    await page.getByLabel("Longest title").fill("5");
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Longest title: at least 20.")).toBeVisible();
    await page.getByRole("button", { name: "Discard" }).click();

    await page.getByRole("button", { name: "Remove Example" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove plugin" }).click();
    await expect(page).toHaveURL(/\/settings\/plugins$/);
    await expect(page.getByRole("link", { name: "Example", exact: true })).toHaveCount(0);
  } finally {
    await remove(admin, "example");
  }
});

test("the example plugin on a finding, in the palette and in the sidebar", async ({ page, context, isMobile }) => {
  await remove(admin, "example");
  await installBundled(admin, "example");
  try {
    const { items } = await (await admin.get("/api/findings?view=all&limit=200")).json();
    const released = items.find((f: { releasedAt: string | null }) => f.releasedAt);
    await page.goto(`/findings/${released.id}`);
    const panel = page.getByRole("region", { name: "Example" });
    await expect(panel.getByText("Seen by the example")).toBeVisible();
    await expect(panel.locator(OWN_ICON)).toBeVisible();
    await panel.getByRole("button", { name: "Say hello" }).click();
    await expect(page.getByText(/Hello from “/)).toBeVisible();

    await page.getByRole("button", { name: "More actions" }).last().click();
    await page.getByRole("menuitem", { name: "Send to the test address" }).click();
    await expect(page.getByRole("dialog").getByText("This sends the finding's number to the test address.")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Send to the test address" }).click();
    await expect(page.getByText("Fill in the test address in the plugin's settings first.")).toBeVisible();

    await page.keyboard.press("Escape");
    await page.goto("/");
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("say hello");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/^Hello, /)).toBeVisible();

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "Example", exact: true }).click();
    const screen = page.frameLocator("iframe");
    await expect(screen.getByRole("cell", { name: "critical" })).toBeVisible();
    await screen.getByRole("button", { name: "Copy as text" }).click();
    await expect(page.getByText("Copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("critical: ");
    const download = page.waitForEvent("download");
    await screen.getByRole("button", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe("severities.txt");
    // It gets the app's typeface, and follows light and dark.
    await expect.poll(() => screen.locator("html").evaluate(() => [...document.fonts].map((f) => `${f.family} ${f.status}`))).toEqual(["Flawtrail loaded"]);
    const dark = () => screen.locator("html").getAttribute("data-theme");
    const before = await dark();
    await page.getByRole("button", { name: "Toggle light and dark mode" }).click();
    await expect.poll(dark).not.toBe(before);
  } finally {
    await remove(admin, "example");
  }
});

test("a screen is in the column of the page, and scrolls at the edge of the window", async ({ page, isMobile }) => {
  const id = "e2e-column";
  const html = `<table id="long"><tr><td>One</td></tr></table><div style="height: 3000px"></div><p>The end</p>`;
  await installFile(admin, pluginFile({ id, views: [{ id: "long", title: "Long", icon: "puzzle", place: "sidebar" }] }, "{}", { long: { html, script: "", css: "body { padding-bottom: 5px; }" } }));
  try {
    await page.goto(`/plugins/${id}/long`);
    const screen = page.frameLocator("iframe"), frame = page.locator("iframe");
    for (const width of isMobile ? [390] : [2560, 1280, 700]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(async () => {
        const [heading, around, inside] = await Promise.all([page.getByRole("heading", { name: "Long", level: 1 }).boundingBox(), frame.boundingBox(), screen.locator("#long").boundingBox()]);
        expect(Math.abs(inside!.x - heading!.x)).toBeLessThanOrEqual(1.5);
        expect(inside!.width).toBeGreaterThan(Math.min(around!.width, 1920) - 90);
        expect(around!.x + around!.width).toBeCloseTo(width, 0);
      }).toPass({ timeout: 5000 });
    }
    await expect(screen.locator("html")).toHaveCSS("scrollbar-width", "thin");
    await screen.getByText("The end").scrollIntoViewIfNeeded();
    await expect(screen.getByText("The end")).toBeInViewport();
    // The heading stays, since only the screen scrolls.
    await expect(page.getByRole("heading", { name: "Long", level: 1 })).toBeInViewport();
  } finally {
    await remove(admin, id);
  }
});

test("a screen has places of its own in the address, and lets a person accept its reports", async ({ page }) => {
  const id = "e2e-places";
  const stamp = Date.now();
  const title = `Report from a screen (e2e ${stamp})`;
  const script = `
    const ctx = await flawtrail.ready;
    const where = document.getElementById("where"), said = document.getElementById("said");
    where.textContent = "At: " + ctx.at;
    flawtrail.onGo((at) => { where.textContent = "At: " + at; });
    document.getElementById("two").onclick = () => flawtrail.go("two");
    document.getElementById("three").onclick = () => flawtrail.go("three", { replace: true });
    const [report] = await flawtrail.call("report");
    document.getElementById("accept").onclick = async () => { try { said.textContent = "Accepted: " + (await flawtrail.accept(report.id)); } catch (e) { said.textContent = e.message; } };`;
  await installFile(
    admin,
    pluginFile(
      { id, permissions: ["read:findings", "read:drafts", "write:inbox"], views: [{ id: "main", title: "Places", place: "sidebar" }], calls: ["report"] },
      `{ calls: { report: async (_, s) => { await s.inbox.add([{ rule: "${stamp}", title: ${JSON.stringify(title)}, severity: "low" }]); return (await s.inbox.list({ report: { rule: "${stamp}" } })).items; } } }`,
      { main: { html: '<p id="where"></p><button id="two">Two</button><button id="three">Three</button><button id="accept">Accept</button><p id="said"></p>', css: "", script } },
    ),
  );
  const { id: engagement } = await (await admin.post("/api/engagements", { data: { title: `Places (e2e ${stamp})`, type: "web_app", systemIds: [] } })).json();
  const mine = async () => ((await (await admin.get("/api/inbox")).json()).items as { id: string; title: string }[]).find((i) => i.title === title);
  try {
    await page.goto(`/plugins/${id}/main?at=one`);
    const screen = page.frameLocator("iframe");
    await expect(screen.getByText("At: one")).toBeVisible();
    await screen.getByRole("button", { name: "Two" }).click();
    await expect(screen.getByText("At: two")).toBeVisible();
    await expect(page).toHaveURL(/\?at=two$/);
    await screen.getByRole("button", { name: "Three" }).click();
    await expect(page).toHaveURL(/\?at=three$/);
    // Three took the place of two.
    await page.goBack();
    await expect(screen.getByText("At: one")).toBeVisible();

    await expect.poll(mine).toBeTruthy();
    const accept = screen.getByRole("button", { name: "Accept" });
    await accept.click();
    const dialog = page.getByRole("dialog", { name: "Accept this report" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(screen.getByText("Accepted: false")).toBeVisible();
    await accept.click();
    await expect(dialog).toContainText(title);
    await dialog.getByRole("combobox", { name: "Engagement" }).click();
    await page.getByRole("option", { name: `Places (e2e ${stamp})` }).click();
    await dialog.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(screen.getByText("Accepted: true")).toBeVisible();
    expect(await mine()).toBeUndefined();
    await accept.click();
    await expect(screen.getByText("Somebody else just triaged this report.")).toBeVisible();
  } finally {
    const left = await mine();
    if (left) await admin.post(`/api/inbox/${left.id}/dismiss`, { data: { reason: "e2e" } });
    await admin.delete(`/api/engagements/${engagement}`);
    await remove(admin, id);
  }
});

test("a screen can't get out of its frame", async ({ page, problems }) => {
  const got: string[] = [];
  const outside = createServer((req, res) => {
    got.push(req.url!);
    res.setHeader("access-control-allow-origin", "*");
    res.end("x");
  });
  await new Promise<void>((r) => outside.listen(3066, r));
  const id = "e2e-escape";
  const script = `
    const out = {};
    addEventListener("message", (e) => { if (e.data === "function") window.fromChild = "opened"; });
    const attempt = async (name, f) => { try { out[name] = String(await f()); } catch (e) { out[name] = "stopped"; } };
    (async () => {
      const ctx = await flawtrail.ready;
      await attempt("cookie", () => document.cookie || "stopped");
      await attempt("storage", () => localStorage.length);
      await attempt("parent", () => parent.document.title);
      await attempt("api", async () => (await fetch("/api/auth/me")).status);
      await attempt("fetch", async () => (await fetch("http://localhost:3066/fetch")).status);
      await attempt("beacon", () => navigator.sendBeacon("http://localhost:3066/beacon") ? "sent" : "stopped");
      await attempt("popup", () => window.open("http://localhost:3066/popup") ? "opened" : "stopped");
      await attempt("top", () => { top.location.href = "http://localhost:3066/top"; return "moved"; });
      const rtc = (w) => { const c = new w.RTCPeerConnection({ iceServers: [] }); c.close(); return "opened"; };
      await attempt("rtc", () => rtc(window));
      const child = (set) => new Promise((done) => { const f = document.createElement("iframe"); set(f); f.onload = () => done(f); document.body.append(f); setTimeout(() => done(f), 500); });
      await attempt("rtcBlank", async () => rtc((await child(() => {})).contentWindow));
      const own = document.querySelector("script[type=module]");
      await attempt("rtcCopied", async () => { await child((f) => { f.srcdoc = '<script nonce="' + own.nonce + '">parent.postMessage(typeof RTCPeerConnection, "*")<' + '/script>'; }); return window.fromChild ?? "stopped"; });
      // A click counts for five seconds, and the test's own steps look like one.
      await new Promise((r) => setTimeout(r, 6000));
      await attempt("copy", () => flawtrail.copy("without a click"));
      await attempt("assign", () => flawtrail.assign({}));
      await attempt("accept", () => flawtrail.accept("a-report"));
      await attempt("script", () => flawtrail.open("javascript:alert(1)"));
      await attempt("otherPlugin", () => flawtrail.call("nothing"));
      new Image().src = "http://localhost:3066/image";
      const f = document.createElement("form"); f.action = "http://localhost:3066/form"; document.body.append(f); try { f.submit(); } catch {}
      const i = document.createElement("iframe"); i.src = "http://localhost:3066/iframe"; document.body.append(i);
      const pre = document.createElement("pre"); pre.id = "out"; pre.textContent = JSON.stringify(out); document.body.append(pre);
      setTimeout(() => { location.href = "http://localhost:3066/self?" + encodeURIComponent(JSON.stringify(ctx)); }, 5000);
    })();`;
  await installFile(admin, pluginFile({ id, views: [{ id: "main", title: "Escape", place: "sidebar" }], calls: ["ok"] }, "{ calls: { ok: () => 1 } }", { main: { html: "<p>hi</p>", css: "", script } }));
  try {
    await page.goto(`/plugins/${id}/main`);
    await page.waitForTimeout(8500);
    const out = JSON.parse((await page.frameLocator("iframe").locator("#out").textContent())!) as Record<string, string>;
    for (const what of ["cookie", "storage", "parent", "api", "fetch", "popup", "rtc", "rtcBlank", "rtcCopied", "copy", "assign", "accept", "otherPlugin"]) expect(out[what], what).toBe("stopped");
    await page.waitForTimeout(6000);
    expect(new URL(page.url()).pathname).toBe(`/plugins/${id}/main`);
    expect(got).toEqual([]);
    // The browser reports what it stopped; that is what this test is about.
    const stopped = /Content Security Policy|Refused to|sandbox|violates|Blocked/i;
    problems.splice(0, problems.length, ...problems.filter((p) => !stopped.test(p)));
  } finally {
    await remove(admin, id);
    outside.closeAllConnections();
    outside.close();
  }
});

test("warnings before QA and delivery advise, and exports and tabs show up in an engagement", async ({ page, isMobile }) => {
  const id = "e2e-work";
  await installFile(
    admin,
    pluginFile(
      {
        id,
        name: "House rules",
        permissions: ["read:engagements", "read:findings", "read:drafts"],
        checks: [{ id: "style", label: "House style", at: "delivery" }],
        exporters: [{ id: "list", label: "Export as a list", description: "One line each." }],
        views: [{ id: "board", title: "Board", place: "engagement" }],
        panels: [{ id: "sum", title: "House sum", place: "engagement" }],
      },
      `{ checks: { style: () => [{ message: "The summary is short." }] }, exporters: { list: () => ({ fileName: "list", files: [{ path: "list.txt", text: "one" }] }) }, panels: { sum: () => ({ blocks: [{ type: "note", text: "Looks good" }, { type: "table", columns: ["A"], rows: [["<b>raw</b>"]] }] }) } }`,
      { board: { html: "<h1>The board</h1>", css: "", script: "" } },
    ),
  );
  try {
    const ids = await engagementIds(admin);
    const list = (await (await admin.get("/api/engagements?status=all")).json()).items as { id: string; status: string }[];
    const e = list.find((x) => x.status === "reporting") ?? list.find((x) => x.status === "active")!;
    expect(Object.values(ids)).toContain(e.id);
    await page.goto(`/engagements/${e.id}`);
    await expect(page.getByRole("region", { name: "House sum" }).getByText("<b>raw</b>")).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Export as a list/ }).click();
    expect((await download).suggestedFilename()).toBe("list.txt");
    if (isMobile) {
      await page.getByRole("button", { name: "More engagement tabs" }).click();
      await page.getByRole("menuitem", { name: "Board" }).click();
    } else await page.getByRole("navigation", { name: "Engagement" }).getByRole("link", { name: "Board" }).click();
    await expect(page.frameLocator("iframe").getByRole("heading", { name: "The board" })).toBeVisible();

    await page.goto(`/engagements/${e.id}/report?deliver=1`);
    const deliver = page.getByRole("dialog");
    await expect(deliver.getByText("The summary is short.")).toBeVisible();
    await expect(deliver.getByRole("button", { name: /Deliver/ })).toBeEnabled();

    // Kept away from plugins: nothing of it is there.
    await admin.patch(`/api/engagements/${e.id}`, { data: { pluginsExcluded: true } });
    try {
      await page.goto(`/engagements/${e.id}`);
      await expect(page.getByRole("link", { name: "Board" })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "House sum" })).toHaveCount(0);
    } finally {
      await admin.patch(`/api/engagements/${e.id}`, { data: { pluginsExcluded: false } });
    }
  } finally {
    await remove(admin, id);
  }
});

test("a scan for a plugin's importer, and a plugin's advice before QA", async ({ page }) => {
  const id = "e2e-qa";
  await remove(admin, "example");
  await installBundled(admin, "example");
  await installFile(
    admin,
    pluginFile(
      { id, name: "House rules", permissions: ["read:engagements", "read:findings", "read:drafts"], checks: [{ id: "style", label: "House style", at: "qa" }] },
      `{ checks: { style: () => [{ message: "Say what an attacker gains." }] } }`,
    ),
  );
  let made: string | undefined;
  try {
    const list = (await (await admin.get("/api/engagements?status=all")).json()).items as { id: string; status: string }[];
    const e = list.find((x) => x.status === "active")!;
    const title = `Plugin import ${Date.now()}`;
    await page.goto(`/engagements/${e.id}/triage?import=1`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/SARIF, Example list/)).toBeVisible();
    await dialog.locator("input[type=file]").setInputFiles({ name: "list.txt", mimeType: "text/plain", buffer: Buffer.from(`#flawtrail-example\nlow, https://example.test, ${title}\n`) });
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await expect(dialog.getByText("as Example list results.")).toBeVisible();
    await expect(dialog.locator("dd").first()).toHaveText("1");

    const all = await (await admin.get(`/api/engagements/${e.id}/findings`)).json();
    made = ((all.items ?? all) as { id: string; title: string }[]).find((f) => f.title === title)?.id;
    expect(made, "the imported finding").toBeTruthy();
    expect((await admin.post(`/api/findings/${made}/transition`, { data: { to: "draft" } })).status()).toBe(200);

    await page.goto(`/engagements/${e.id}/findings/${made}`);
    await page.getByRole("button", { name: /Send to QA/ }).click();
    const advice = page.getByRole("dialog", { name: "Check before you send to QA" });
    await expect(advice.getByText("Say what an attacker gains.")).toBeVisible();
    await advice.getByRole("button", { name: "Go back" }).click();
    expect((await (await admin.get(`/api/findings/${made}`)).json()).state).toBe("draft");
    await page.getByRole("button", { name: /Send to QA/ }).click();
    await advice.getByRole("button", { name: "Send anyway" }).click();
    await expect.poll(async () => (await (await admin.get(`/api/findings/${made}`)).json()).state).toBe("in_review");
  } finally {
    if (made) {
      await admin.post(`/api/findings/${made}/transition`, { data: { to: "draft" } });
      await admin.delete(`/api/findings/${made}`);
    }
    await remove(admin, id);
    await remove(admin, "example");
  }
});
