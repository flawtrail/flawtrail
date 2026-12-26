import { test, expect, hydrated } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Pages come from the server finished, and stay where they are while they
// start. Long lists come in parts.

const text = (html: string) => html.replace(/<(script|style|template)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

test("the server sends pages with their content, menu included", async ({ page, playwright, baseURL, isMobile }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const read = async <T>(path: string) => (await (await api.get(path)).json()) as T;
  const [home, inbox, templates] = await Promise.all([
    read<{ counts: { inbox: number }; recent: { title: string }[] }>("/api/home?counts=1"),
    read<{ items: { title: string }[] }>("/api/inbox"),
    read<{ templates: { id: string }[] }>("/api/finding-templates"),
  ]);
  await api.dispose();
  const pages: [string, string | RegExp][] = [
    ["/", /Good (morning|afternoon|evening)/],
    ["/findings", /Any merchant can refund/],
    ["/inbox", inbox.items[0]!.title],
    ["/activity", /signed in/i],
    [`/library/templates/${templates.templates[0]!.id}`, /Description/],
    ["/library/snippets", /Snippets/],
  ];
  for (const [path, has] of pages) {
    const said = text(await (await page.request.get(path)).text());
    if (typeof has === "string") expect(said, path).toContain(has);
    else expect(said, path).toMatch(has);
    // On a phone the menu is closed.
    if (!isMobile) for (const e of home.recent) expect(said, `${path}: recent engagements in the menu`).toContain(e.title);
  }
});

test("nothing on a page moves while it starts", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { moved: number };
    w.moved = 0;
    // The badge of the development server has no node to point at.
    const ours = (e: { sources?: { node: Node | null }[] }) => e.sources?.some((s) => s.node);
    new PerformanceObserver((l) => (l.getEntries() as unknown as { value: number; sources: { node: Node | null }[] }[]).forEach((e) => ours(e) && (w.moved += e.value))).observe({ type: "layout-shift", buffered: true });
  });
  // The first visit tells the server how wide this screen is and what time zone it is in.
  await page.goto("/");
  await expect.poll(async () => (await page.context().cookies()).map((c) => c.name)).toContain("sk-vw");
  for (const path of ["/", "/engagements", "/findings", "/inbox", "/systems", "/activity", "/library/templates", "/library/snippets", "/settings/themes", "/settings/account"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    // A finished build stays at 0. The development server swaps its style sheets once, which moves a little.
    expect(await page.evaluate(() => (window as unknown as { moved: number }).moved), path).toBeLessThan(0.05);
  }
});

test("the browser starts from the width the server drew for", async ({ page, playwright, baseURL, isMobile }) => {
  const width = isMobile ? 390 : 900;
  const api = await apiAs(playwright, baseURL!, "admin");
  const id = (await engagementIds(api))["PT-26-011"];
  await api.dispose();
  // Another page writes the width while this one is on its way, so the server drew without knowing it.
  await page.addInitScript((w) => { document.cookie = `sk-vw=${w}; path=/`; }, width);
  await page.setViewportSize({ width, height: 800 });
  await page.goto(`/engagements/${id}/report`);
  // `page` fails this test when what the browser expects isn't what the server drew.
  await hydrated(page);
  await expect(page.getByRole("button", { name: "Toggle outline" })).toHaveAttribute("aria-pressed", "false");
});

test("a long list starts with 50 and shows more when asked", async ({ page, playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  const { id } = (await (await api.post("/api/engagements", { data: { title: `Long list (e2e ${Date.now()})`, type: "web_app", systemIds: [] } })).json()) as { id: string };
  try {
    const findings = Array.from({ length: 53 }, (_, i) => ({ title: `Number ${i + 1} of many`, severity: "low", cvssVector: "", cwe: "", owasp: "", affected: [], references: [], tags: [], systemId: null }));
    expect((await api.post(`/api/engagements/${id}/findings/import`, { data: { findings } })).ok()).toBe(true);
    const rows = page.getByRole("link", { name: /Number \d+ of many/ }).filter({ visible: true });
    await page.goto(`/findings?engagement=${id}`);
    await expect(rows).toHaveCount(50);
    await expect(page.getByText("50 of 53", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(rows).toHaveCount(53);
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
    // It is in the address, so coming back shows as much.
    await expect(page).toHaveURL(/[?&]show=100/);
    await page.reload();
    await expect(rows).toHaveCount(53);
    // Another choice starts from the top.
    await page.getByPlaceholder(/Search/).first().fill("Number 5");
    await expect(rows).toHaveCount(5);
    await expect(page).not.toHaveURL(/[?&]show=/);
  } finally {
    await api.delete(`/api/engagements/${id}`);
    await api.dispose();
  }
});

test("the filters above a list only name what somebody can open", async ({ playwright, baseURL }) => {
  const owner = await apiAs(playwright, baseURL!, "owner");
  const nobody = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const ids = (x: { id: string }[]) => x.map((i) => i.id).sort();
  const read = async <T>(path: string) => (await (await owner.get(path)).json()) as T;
  const [offered, systems, engagements] = await Promise.all([
    read<{ systems: { id: string }[]; engagements: { id: string }[] }>("/api/filters"),
    read<{ items: { id: string }[] }>("/api/systems"),
    read<{ items: { id: string }[] }>("/api/engagements?status=all"),
  ]);
  expect(ids(offered.systems)).toEqual(ids(systems.items));
  expect(ids(offered.engagements)).toEqual(ids(engagements.items));
  expect((await nobody.get("/api/filters")).status()).toBe(401);
  await Promise.all([owner.dispose(), nobody.dispose()]);
});

test("the menu is right after going to another page without loading it anew", async ({ page, isMobile }) => {
  test.skip(isMobile, "the menu is closed on a phone");
  await page.goto("/findings");
  await hydrated(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  const before = await menu.innerText();
  await menu.getByRole("link", { name: "Systems" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Systems" })).toBeVisible();
  await expect.poll(() => menu.innerText()).toBe(before);
});
