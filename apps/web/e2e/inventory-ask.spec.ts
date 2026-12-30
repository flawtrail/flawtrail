import http from "node:http";
import type { AddressInfo } from "node:net";
import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { expectUsable } from "./accessible";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// A vulnerability is announced: which hosts have it, which can't anybody tell, and what then. By hand, which needs no AI, and
// with an assistant that reads the advisory or writes a search. That one is a stand-in on this machine: nothing goes to a real one.

test.afterAll(() => closeDb());

const [OLD, NEW, BLANK, OTHER] = ["10.42.16.24", "10.42.16.25", "10.42.16.26", "10.42.17.5"];
async function filled(admin: APIRequestContext) {
  const m = `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const post = async (path: string, data: object) => {
    const r = await admin.post(path, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return (await r.json()) as { id: string };
  };
  const { id } = await post("/api/customers", { name: `Aster ${m}`, key: `V${m.slice(-6)}`.toUpperCase() });
  const nginx = (value: string, hostname: string, version?: string) => ({ type: "ip" as const, value, hostname, services: [{ port: 443, name: "https", software: [{ product: "nginx", ...(version && { version }) }] }] });
  await takeIn(db, {
    source: await byHand(db), customerId: id, byId: null, held: true,
    assets: [{ ...nginx(OLD, "portal-01", "1.24.0"), exposure: [{ level: "exposed" as const }] }, nginx(NEW, "portal-02", "1.27.1"), nginx(BLANK, "build-01"), { type: "ip", value: OTHER, hostname: "db-01", services: [{ port: 5432, name: "postgresql", software: [{ product: "PostgreSQL", version: "18.1" }] }] }],
  });
  return { id, m, post, page: `/inventory?customer=${id}`, away: async () => expect((await admin.delete(`/api/customers/${id}`)).ok()).toBe(true) };
}
const lists = async (page: Page, keys: string[]) => {
  const rows = page.locator("main").getByRole("link", { name: /^10\.42\.\d+\.\d+(?![\d/])/ }).filter({ visible: true });
  await expect.poll(async () => (await rows.allInnerTexts()).map((t) => /10\.42\.\d+\.\d+/.exec(t)![0]).sort()).toEqual([...keys].sort());
};
const bar = (page: Page) => page.getByRole("search", { name: "Search and filters" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Find affected assets" });

test("hosts with an affected version, and those where nobody can tell, without any AI", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  await page.goto(c.page);
  await lists(page, [OLD, NEW, BLANK, OTHER]);
  await bar(page).getByRole("button", { name: "Find affected" }).click();
  const d = dialog(page);
  await d.getByLabel("Name").fill("nginx");
  // What can't be read is said at once, and nothing is searched for.
  await d.getByRole("textbox", { name: "Affected versions" }).fill("a few old ones");
  await expect(d.getByText("These versions can't be read.")).toBeVisible();
  await expect(d.getByRole("button", { name: "Find hosts" })).toBeDisabled();
  await d.getByRole("textbox", { name: "Affected versions" }).fill("1.3.9 to 1.25.3");
  await expect(d.getByText("Means: from 1.3.9 and up to 1.25.3")).toBeVisible();
  await page.keyboard.press("Enter");

  const sure = d.getByRole("region", { name: "Affected by version" });
  await expect(sure.getByRole("listitem")).toHaveCount(1);
  await expect(sure.getByRole("listitem")).toContainText(new RegExp(`${OLD.replaceAll(".", "\\.")}.*portal-01.*nginx 1\\.24\\.0.*443/tcp.*Internet exposed`, "s"));
  await expect(sure).toContainText("1 is internet exposed");
  const check = d.getByRole("region", { name: "Version not known, check these" });
  await expect(check.getByRole("listitem")).toContainText(BLANK);
  await expectUsable(page, "hosts that a vulnerability affects");
  await expectNoHorizontalOverflow(page);

  // Another version, and what was found before is gone.
  await d.getByRole("textbox", { name: "Affected versions" }).fill("< 1.20");
  await expect(sure).toHaveCount(0);
  await d.getByLabel("Name").fill("Apache httpd");
  await d.getByRole("button", { name: "Find hosts" }).click();
  await expect(d.getByText("No host here has software with this name.")).toBeVisible();

  // Kept as a view, and opened as a list, where the filter says in words what it is.
  await d.getByLabel("Name").fill("nginx");
  await d.getByRole("textbox", { name: "Affected versions" }).fill("< 1.25.4");
  await d.getByRole("button", { name: "Find hosts" }).click();
  await sure.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByLabel("Name", { exact: true }).last()).toHaveValue("nginx before 1.25.4");
  await page.getByRole("dialog").last().getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText("View saved")).toBeVisible();
  await sure.getByRole("link", { name: "Open as a list" }).click();
  await expect(d).toHaveCount(0);
  await lists(page, [OLD]);
  await expect(bar(page).getByRole("button", { name: /Software\s*is\s*nginx before 1\.25\.4/ })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("software")).toBe("nginx<1.25.4");
  if (!isMobile(page)) await expect(page.getByRole("link", { name: /nginx before 1\.25\.4/ })).toBeVisible();
  await c.away();
});

test("versions in the search and in the software filter", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  await page.goto(c.page);
  await lists(page, [OLD, NEW, BLANK, OTHER]);
  const box = bar(page).getByRole("combobox");
  await box.click();
  await box.pressSequentially("software:nginx>=1.25");
  await expect(page.getByRole("option", { name: "Software is nginx from 1.25" })).toBeVisible();
  await page.keyboard.press("Enter");
  await lists(page, [NEW]);
  await bar(page).getByRole("button", { name: "Clear the Software filter" }).click();
  await lists(page, [OLD, NEW, BLANK, OTHER]);

  await bar(page).getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("menuitem", { name: "Software" }).click();
  const values = page.getByRole("dialog");
  await values.getByText("nginx", { exact: true }).click();
  await lists(page, [OLD, NEW, BLANK]);
  await values.getByLabel("Before version").fill("1.25.4");
  await expectUsable(page, "the field for a version in the software filter");
  await page.keyboard.press("Enter");
  await lists(page, [OLD]);
  await expect(bar(page).getByRole("button", { name: /Software\s*is\s*nginx before 1\.25\.4/ })).toBeVisible();
  await c.away();
});

test("the hosts that somebody ticks are linked to the finding", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const c = await filled(admin);
  const engagement = (await c.post("/api/engagements", { title: `Portal ${c.m}`, customerId: c.id, type: "web_app" })).id;
  const finding = (await c.post(`/api/engagements/${engagement}/findings`, { title: `Old nginx ${c.m}` })).id;
  await page.goto(`/findings/${finding}`);
  const section = page.getByRole("region", { name: "Affected assets" });
  await section.getByRole("button", { name: "Find affected" }).click();
  const d = dialog(page);
  await d.getByLabel("Name").fill("nginx");
  await d.getByRole("textbox", { name: "Affected versions" }).fill("< 1.25.4");
  await d.getByRole("button", { name: "Find hosts" }).click();
  // Nothing is ticked before somebody does it.
  await expect(d.getByRole("button", { name: /^Link/ })).toBeDisabled();
  await d.getByRole("region", { name: "Affected by version" }).getByText("Select all").click();
  await expectUsable(page, "hosts to link to a finding");
  await d.getByRole("button", { name: "Link 1 asset" }).click();
  await expect(d).toHaveCount(0);
  await expect(section.getByRole("link", { name: OLD })).toBeVisible();
  await expect(section.getByRole("link", { name: BLANK })).toHaveCount(0);
  const { items } = (await (await admin.get(`/api/findings/${finding}/assets`)).json()) as { items: { service: { port: number } | null }[] };
  expect(items).toMatchObject([{ service: { port: 443 } }]);
  expect((await admin.delete(`/api/findings/${finding}`)).ok()).toBe(true);
  expect((await admin.delete(`/api/engagements/${engagement}`)).ok()).toBe(true);
  await c.away();
});

// ── With an assistant ──

test.describe("with an assistant", () => {
  test.skip(({ isMobile: phone }) => phone, "the dialog is the same on phones; this runs it once");
  test.skip(!/^http:\/\/localhost[:/]/.test(process.env.E2E_BASE_URL ?? "http://localhost:3000"), "the stand-in provider runs on this machine, where a deployed server can't reach it");

  const ADVISORY = "nginx 1.3.9 to 1.25.3 with the HTTP/3 module can be made to read freed memory. Fixed in 1.25.4.";
  let provider: http.Server;
  let api: APIRequestContext;
  let saved: { enabled: boolean; provider: string; model: string; baseUrl: string } | null = null;
  const received: string[] = [];
  let answer = "";

  test.beforeAll(async ({ playwright, baseURL }) => {
    provider = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        received.push(body);
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const piece of answer.match(/[\s\S]{1,10}/g) ?? []) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
    api = await playwright.request.newContext({ baseURL, storageState: test.info().project.use.storageState, extraHTTPHeaders: { origin: baseURL! } });
    const now = await (await api.get("/api/settings/ai")).json();
    // Never over a real one: its key can't be put back.
    test.skip(now.configured || now.keySet, "a real AI provider is set up here; the test leaves it alone");
    saved = { enabled: now.enabled, provider: now.provider, model: now.model, baseUrl: now.baseUrl };
    expect((await api.patch("/api/settings/ai", { data: { enabled: true, provider: "openai", baseUrl: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`, model: "stand-in" } })).ok()).toBe(true);
  });
  test.afterAll(async () => {
    if (saved) await api.patch("/api/settings/ai", { data: { ...saved, apiKey: "" } });
    await api?.dispose();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  });

  test("an advisory that somebody pastes becomes a search, and nothing of the inventory is sent", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const c = await filled(admin);
    await page.goto(c.page);
    await lists(page, [OLD, NEW, BLANK, OTHER]);
    await bar(page).getByRole("button", { name: "Find affected" }).click();
    const d = dialog(page);
    await expect(d.getByText("Nothing from the inventory is.")).toBeVisible();
    received.length = 0;
    answer = JSON.stringify({ products: [{ kind: "software", names: ["nginx"], vendor: "F5", versions: [">=1.3.9 <=1.25.3"] }], ports: ["443/udp"], check: ["Whether the HTTP/3 module is on."], why: "The first sentence names the versions." });
    await d.getByLabel("Advisory or description").fill(ADVISORY);
    await d.getByRole("button", { name: "Read with AI" }).click();
    await expect(d.getByText("The AI read this from the text you pasted. Check it against the advisory.")).toBeVisible();
    await expect(d.getByText("Whether the HTTP/3 module is on.")).toBeVisible();
    await expect(d.getByRole("textbox", { name: "Affected versions" })).toHaveValue("1.3.9 - 1.25.3");
    await expect(d.getByText("The text names 443/udp.")).toBeVisible();
    await expect(d.getByRole("region", { name: "Affected by version" }).getByRole("listitem")).toContainText(OLD);
    await expectUsable(page, "what the assistant read");
    expect(received).toHaveLength(1);
    expect(received[0]).toContain(ADVISORY);
    for (const own of [OLD, BLANK, "portal-01", "build-01", c.m, c.id]) expect(received[0]).not.toContain(own);

    // A version that the model has from somewhere else isn't used.
    answer = JSON.stringify({ products: [{ kind: "software", names: ["nginx"], vendor: "", versions: ["<1.29.8"] }], ports: [], check: [], why: "" });
    await d.getByLabel("Advisory or description").fill("There is something with nginx.");
    await d.getByRole("button", { name: "Read with AI" }).click();
    await expect(d.getByText("The text names no versions.")).toBeVisible();
    await expect(d.getByRole("textbox", { name: "Affected versions" })).toHaveValue("");
    await expect(d.getByRole("region", { name: "Affected versions not given, check these" }).getByRole("listitem")).toHaveCount(3);

    // One product with versions and one without: what the inventory knows isn't called unknown.
    answer = JSON.stringify({ products: [{ kind: "software", names: ["nginx"], vendor: "", versions: ["<1.25.4"] }, { kind: "software", names: ["PostgreSQL"], vendor: "", versions: [] }], ports: [], check: [], why: "" });
    await d.getByLabel("Advisory or description").fill("nginx before 1.25.4, and maybe PostgreSQL.");
    await d.getByRole("button", { name: "Read with AI" }).click();
    await expect(d.getByRole("region", { name: "Affected by version" }).getByRole("listitem")).toContainText(OLD);
    await expect(d.getByRole("region", { name: "Version not known, check these" }).getByRole("listitem")).toContainText(BLANK);
    await expect(d.getByRole("region", { name: "Affected versions not given, check these" }).getByRole("listitem")).toContainText(OTHER);

    // An answer in another form twice.
    answer = "I think it is nginx.";
    await d.getByRole("button", { name: "Read with AI" }).click();
    await expect(d.getByRole("alert")).toContainText("The AI's answer couldn't be used.");
    answer = JSON.stringify({ products: [], ports: [], check: [], why: "" });
    await d.getByRole("button", { name: "Read with AI" }).click();
    await expect(d.getByRole("alert")).toContainText("The AI found no software in that text.");
    await page.keyboard.press("Escape");
    await expect(bar(page).getByRole("button", { name: "Find affected" })).toBeFocused();
    await c.away();
  });

  test("a question in plain words becomes filters that one can change", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const c = await filled(admin);
    await page.goto(`${c.page}&tag=PCI`);
    const button = bar(page).getByRole("button", { name: "Ask in plain words" });
    await button.click();
    const d = page.getByRole("dialog", { name: "Ask in plain words" });
    await expect(d.getByRole("textbox")).toBeFocused();
    answer = JSON.stringify({ list: "hosts", search: "service:http,https owner:none software:nginx<1.25.4", missing: [] });
    received.length = 0;
    await d.getByRole("textbox").fill("Old web servers without an owner");
    await expectUsable(page, "asking in plain words");
    await page.keyboard.press("Enter");
    await expect(d).toHaveCount(0);
    await lists(page, [OLD]);
    // A new search: the filter from before is gone, and the new ones stand there.
    await expect(bar(page).getByRole("button", { name: /Owner\s*is\s*Unassigned/ })).toBeVisible();
    await expect(bar(page).getByRole("button", { name: /Service\s*is\s*http, https/ })).toBeVisible();
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ customer: c.id, owner: "none", service: "http,https", software: "nginx<1.25.4" });
    expect(received).toHaveLength(1);
    for (const own of [OLD, "portal-01", c.m, c.id]) expect(received[0]).not.toContain(own);

    // What can't be searched for is said, and it stays open.
    await button.click();
    answer = JSON.stringify({ list: "hosts", search: "", missing: ["How much memory a host has isn't known here."] });
    await d.getByRole("textbox").fill("Hosts with little memory");
    await page.keyboard.press("Enter");
    await expect(d.getByText("How much memory a host has isn't known here.")).toBeVisible();
    await lists(page, [OLD]);
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    await c.away();
  });
});
