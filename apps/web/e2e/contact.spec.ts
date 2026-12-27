import type { APIRequestContext } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// The card behind a name says how to reach that person, to whoever works with them.

interface Card { reach: { email: string; phone: string } | null; answersFor: { name: string; reach: { email: string } | null } | null; systems: { key: string }[]; worksAt: string | null }
const person = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })).id;
const card = async (api: APIRequestContext, email: string) => {
  const r = await api.get(`/api/people/${await person(email)}`);
  return r.ok() ? ((await r.json()) as Card) : r.status();
};
const MARIA = "maria.haugen@nordlys.example";

test.afterAll(() => prisma.$disconnect());

test("a tester finds the owner of a system on the finding", async ({ page, context, playwright, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const admin = await apiAs(playwright, baseURL!, "admin");
  const engagement = (await engagementIds(admin))["PT-26-011"];
  const { items } = (await (await admin.get(`/api/engagements/${engagement}/findings`)).json()) as { items: { id: string }[] };
  await admin.dispose();
  await page.goto(`/engagements/${engagement}/findings/${items[0]!.id}`);
  await page.getByRole("button", { name: "Maria Haugen" }).first().click();
  const shown = page.getByRole("dialog");
  await expect(shown.getByRole("link", { name: MARIA })).toHaveAttribute("href", `mailto:${MARIA}`);
  await expect(shown.getByRole("link", { name: "+47 00 00 00 12" })).toHaveAttribute("href", "tel:+4700000012");
  await expect(shown.getByRole("link", { name: /Customer portal/ })).toBeVisible();
  await shown.getByRole("button", { name: "Copy the email address" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MARIA);
  // The address stands on one line, also in a card on a phone.
  expect(await shown.getByRole("link", { name: MARIA }).evaluate((a) => a.getBoundingClientRect().height)).toBeLessThan(40);
  await page.keyboard.press("Escape");
  await expect(shown).toHaveCount(0);
});

test("the card leads to a page of its own", async ({ page }) => {
  await page.goto("/systems");
  await page.getByRole("main").getByRole("link", { name: /Customer portal/ }).first().click();
  await page.getByRole("region", { name: "Owners" }).getByRole("button", { name: /^Maria Haugen/ }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Open profile" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Maria Haugen" })).toBeVisible();
  await expect(page).toHaveURL(/\/people\//);
  await expect(page.getByRole("region", { name: "Contact" }).getByRole("link", { name: MARIA })).toBeVisible();
  await expect(page.getByRole("region", { name: "Looks after" }).getByRole("link", { name: /Customer portal/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Open findings" }).getByRole("link").first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  // Rendered on the server, so a link to it can be shared.
  expect(await (await page.request.get(page.url())).text()).toContain(MARIA);
  await page.goto("/people/nobody");
  await expect(page.getByRole("heading", { name: "There is nothing here" })).toBeVisible();
  await expect(page.getByText("That person doesn't exist, or you don't work together on anything.")).toBeVisible();
});

test("somebody's page lists only what the one who looks can open", async ({ playwright, baseURL }) => {
  type Work = { engagements: { now: { code: string; role: string }[]; before: { code: string; role: string }[] }; fixes: { items: { id: string }[]; total: number }; systems: { key: string }[]; away: unknown[] };
  const [admin, tester, owner, consultant] = await Promise.all((["admin", "tester", "owner", "consultant"] as const).map((w) => apiAs(playwright, baseURL!, w)));
  const work = async (api: APIRequestContext, email: string) => {
    const r = await api.get(`/api/people/${await person(email)}/work`);
    return r.ok() ? ((await r.json()) as Work) : r.status();
  };
  try {
    const all = (await work(admin!, "ingrid.solberg@nordlys.example")) as Work;
    const some = (await work(owner!, "ingrid.solberg@nordlys.example")) as Work;
    const codes = (w: Work) => [...w.engagements.now, ...w.engagements.before].map((e) => e.code);
    expect(codes(all).length).toBeGreaterThan(codes(some).length);
    // Somebody who sees every engagement sees every part they play in one.
    expect([...all.engagements.now, ...all.engagements.before].map((e) => e.role)).toEqual(expect.arrayContaining(["lead", "reviewer"]));
    // To an owner, only what was delivered to them and who led it.
    const { items } = (await (await owner!.get("/api/engagements?status=all")).json()) as { items: { code: string }[] };
    const open = items.map((e) => e.code);
    expect(codes(some).every((c) => open.includes(c))).toBe(true);
    expect(some.engagements.before.every((e) => e.role === "lead")).toBe(true);
    expect(some.away).toEqual([]);

    // Findings on their systems, as far as each of them is let in.
    const nina = "nina.pedersen@nordlys.example";
    expect(((await work(admin!, nina)) as Work).systems.map((s) => s.key)).toContain("SCADA");
    const seen = await work(consultant!, nina);
    if (typeof seen === "object") expect(seen.systems.map((s) => s.key)).not.toContain("SCADA");
    for (const f of ((await work(tester!, MARIA)) as Work).fixes.items) expect((await tester!.get(`/api/findings/${f.id}`)).ok()).toBe(true);
    // The same people as for the card, and nobody else.
    expect(await work(owner!, "kari.vik@fjellnett.example")).toBe(404);
    expect(await work(consultant!, "ole.strand@nordlys.example")).toBe(404);
  } finally {
    await Promise.all([admin, tester, owner, consultant].map((a) => a!.dispose()));
  }
});

test("only who works with somebody sees how to reach them", async ({ playwright, baseURL }) => {
  const [admin, tester, owner, consultant] = await Promise.all((["admin", "tester", "owner", "consultant"] as const).map((w) => apiAs(playwright, baseURL!, w)));
  try {
    // Everybody inside looks up colleagues, and an agent has somebody who answers for it.
    expect(await card(tester!, MARIA)).toMatchObject({ reach: { email: MARIA, phone: "+47 00 00 00 12" }, worksAt: null });
    expect(await card(tester!, "api-fuzzer@agents.nordlys.example")).toMatchObject({ reach: null, answersFor: { name: "Aisha Rahman", reach: { email: "aisha.rahman@nordlys.example" } } });

    // An owner reaches the lead of what was delivered to them, and nobody at a customer.
    expect(await card(owner!, "ingrid.solberg@nordlys.example")).toMatchObject({ reach: { email: "ingrid.solberg@nordlys.example" } });
    expect(await card(owner!, "kari.vik@fjellnett.example")).toBe(404);

    // A consultant reaches the owner of a system they test, and nobody at a customer they don't work for.
    expect(await card(consultant!, "erik.dahl@nordlys.example")).toMatchObject({ reach: { phone: "+47 00 00 00 13" } });
    expect(await card(consultant!, "kari.vik@fjellnett.example")).toBe(404);
    expect(await card(consultant!, "ole.strand@nordlys.example")).toBe(404);
    // Which systems somebody has is only told as far as the one who asks sees them.
    expect(((await card(consultant!, "nina.pedersen@nordlys.example")) as Card).systems ?? []).not.toContainEqual(expect.objectContaining({ key: "SCADA" }));
  } finally {
    await Promise.all([admin, tester, owner, consultant].map((a) => a!.dispose()));
  }
});

test("people keep their own phone number up to date", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const before = ((await (await admin.get("/api/account")).json()) as { phone: string }).phone;
  try {
    expect((await admin.patch("/api/account", { data: { phone: "call me" } })).status()).toBe(400);
    await page.goto("/settings/account");
    const field = page.getByLabel("Phone");
    await field.fill("+47 00 00 00 99");
    await page.getByRole("button", { name: /^Save/ }).first().click();
    await expect.poll(async () => ((await (await admin.get("/api/account")).json()) as { phone: string }).phone).toBe("+47 00 00 00 99");
  } finally {
    await admin.patch("/api/account", { data: { phone: before } });
    await admin.dispose();
  }
});

test.describe("as a system owner", () => {
  test.use({ storageState: storageFor("owner") });

  test("the page of a test says who to ask", async ({ page, playwright, baseURL }) => {
    const owner = await apiAs(playwright, baseURL!, "owner");
    const id = (await engagementIds(owner))["PT-26-011"];
    await owner.dispose();
    await page.goto(`/engagements/${id}`);
    await page.getByRole("button", { name: "Ingrid Solberg" }).first().click();
    await expect(page.getByRole("link", { name: "ingrid.solberg@nordlys.example" })).toBeVisible();
  });
});
