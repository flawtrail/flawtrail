import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { sourceFor, takeIn } from "@flawtrail/db/inventory";
import { PEOPLE } from "./env";
import { expect, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// An engagement and the inventory: the team takes details over for its targets, keeps them until it accepts others, and
// gives back what it corrected when that is on. Never what it copied.

test.afterAll(() => closeDb());

const ADDRESS = "10.42.16.24";
const hours = (n: number) => new Date(Date.now() - n * 3_600_000);

async function start(admin: APIRequestContext) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 90 + 10)}`;
  const send = async <T = { id: string }>(method: "post" | "patch" | "put", path: string, data: unknown) => {
    const r = await admin[method](path, { data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return (await r.json()) as T;
  };
  const [aster, orbit] = await Promise.all(["Aster", "Orbit"].map(async (name) => (await send("post", "/api/customers", { name: `${name} ${stamp}`, key: `${name[0]}${stamp.slice(-6)}` })).id));
  const teams = { first: `Platform ${stamp}`, then: `Customer experience ${stamp}` };
  for (const name of Object.values(teams)) await send("post", "/api/groups", { name, customerId: aster });
  const says = async (kind: "plugin" | "import", name: string, customerId: string, at: Date, more: object) =>
    (await takeIn(db, {
      source: await sourceFor(db, kind, `${kind}:e2e-${name.toLowerCase()}`, name, { customers: ["*"], creates: "auto", sees: "auto", exposure: "auto", tags: "auto", others: "auto" }),
      customerId, assets: [{ type: "ip", value: ADDRESS, ...more }], observedAt: at,
    })).results[0]!.assetId!;
  const portal = await says("import", "Nmap", aster!, hours(5), { hostname: "portal-01", services: [{ port: 443, name: "https", product: "nginx", version: "1.28" }] });
  await says("plugin", "ServiceNow", aster!, hours(4), { team: teams.first, environment: "Production", tags: ["Web"] });
  const other = await says("import", "Nmap", orbit!, hours(5), { hostname: "pick-01" });
  const engagement = (await send("post", "/api/engagements", { title: `Portal ${stamp}`, customerId: aster, type: "web_app" })).id;
  await send("put", `/api/engagements/${engagement}/scope`, { items: [{ kind: "host", value: ADDRESS, notes: "Office hours only" }, { kind: "url", value: "https://shop.example/checkout" }, { kind: "ip_range", value: "10.42.16.0/24" }] });
  return { stamp, aster: aster!, portal, other, engagement, teams, send, says };
}

/** The middles of the fields in each row, from the top of the page. */
const middles = (page: Page) =>
  page.locator(".scope-rows tr[data-scope-row]").evaluateAll((rows) =>
    rows.map((r) => [...r.children].flatMap((cell) => {
      const field = (cell as HTMLElement).offsetWidth ? cell.querySelector("input, button") : null;
      const box = field?.getBoundingClientRect();
      return box ? [box.top + box.height / 2] : [];
    })),
  );

test("the team takes details over for its targets, and keeps them until it accepts others", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { aster, portal, other, engagement, teams, says } = await start(admin);
  const beside = JSON.stringify(await db.InventoryAsset.first({ id: other }));
  await page.goto(`/engagements/${engagement}/scope`);
  await page.getByRole("button", { name: "Enrich from inventory" }).click();
  const dialog = page.getByRole("dialog", { name: "Enrich from the asset inventory" });
  const target = dialog.getByRole("region", { name: ADDRESS });
  await expect(target).toContainText(teams.first);
  await expect(target).toContainText("ServiceNow");
  await expect(target.getByRole("checkbox", { name: "Support team" })).toBeChecked();
  await expect(target.getByRole("checkbox", { name: "Open services" })).not.toBeChecked();
  await dialog.getByText("2 targets without a match").click();
  await expect(dialog).toContainText("The inventory knows 1 address in this range.");
  await expect(dialog).toContainText("https://shop.example/checkout");
  await dialog.getByRole("button", { name: "Enrich 1 target" }).click();
  await expect(dialog).toHaveCount(0);

  // Nothing about the scope itself changes, and every row stays on one line.
  const open = page.getByRole("button", { name: `From the inventory about ${ADDRESS}` }).locator("visible=true");
  await expect(open).toContainText(teams.first);
  await expect(page.locator("[data-scope-row]")).toHaveCount(3);
  if (!isMobile(page)) for (const line of await middles(page)) for (const y of line) expect(Math.abs(y - line[0]!)).toBeLessThan(1);

  // ServiceNow says somebody else now. The inventory follows, the engagement waits.
  await says("plugin", "ServiceNow", aster, hours(1), { team: teams.then, environment: "Production", tags: ["Web"] });
  expect(await (await admin.get(`/api/inventory/assets/${portal}`)).text()).toContain(teams.then);
  await page.reload();
  await expect(page.getByText("The inventory has changed for 1 target.")).toBeVisible();
  const line = page.getByRole("button", { name: new RegExp(`inventory about ${ADDRESS.replaceAll(".", "\\.")}`) }).locator("visible=true");
  await expect(line).toContainText("Updates available");
  await expect(line).toContainText(teams.first);
  await page.getByRole("button", { name: "Show updates" }).click();
  const sheet = page.getByRole("dialog", { name: "From the asset inventory" });
  await expect(sheet).toContainText(teams.then);
  await expect(sheet).toContainText("Approved by");
  await sheet.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(sheet.getByText("Update available")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(line).toContainText(teams.then);
  await expect(page.getByText("The inventory has changed")).toHaveCount(0);
  // The same address of another customer is another asset, and nobody touched it.
  expect(JSON.stringify(await db.InventoryAsset.first({ id: other }))).toBe(beside);
});

test("an engagement gives back what was corrected in it, and only when that is on", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The same windows; the way there on a phone is in the test above.");
  const [admin, tester] = await Promise.all([apiAs(playwright, baseURL!, "admin"), apiAs(playwright, baseURL!, "tester")]);
  const { aster, portal, engagement, send, says, teams } = await start(admin);
  await db.EngagementMember.create({ engagementId: engagement, userId: (await db.User.where({ email: PEOPLE.tester }).select("id").first())!.id, role: "tester" });
  const url = `/api/engagements/${engagement}/inventory`;
  const rules = (key: "findings" | "engagements", mode: string) => send("patch", "/api/inventory/settings", { customer: aster, set: { [key]: { mode } } });
  const facts = async () => (await db.InventoryFact.where({ assetId: portal }).select("id").all()).length;
  const environment = async () => (await db.InventoryAsset.first({ id: portal }))!.environment;
  // Findings alone being on changes nothing for engagements.
  await rules("findings", "review");
  await rules("engagements", "off");
  const { targets } = (await (await admin.get(`${url}/offer`)).json()) as { targets: { target: string; assets: { id: string; fields: { field: string; stamp: string }[] }[] }[] };
  const host = targets.find((t) => t.target === `host ${ADDRESS}`)!;
  const take = host.assets[0]!.fields.filter((f) => ["environment", "tags", "support_team"].includes(f.field)).map(({ field, stamp }) => ({ field, stamp }));
  await send("post", url, { targets: [{ target: host.target, assetId: portal, fields: take }] });
  const before = await facts();
  await send("patch", url, { do: "write", target: host.target, field: "tags", value: ["Web", "Payments"] });
  expect((await admin.get(`${url}/give`)).status()).toBe(409);
  await page.goto(`/engagements/${engagement}/scope`);
  await expect(page.getByRole("button", { name: "Enrich from inventory" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Update inventory" })).toHaveCount(0);
  expect(await facts()).toBe(before);

  // What stands in a plan isn't confirmed by anybody yet.
  await rules("engagements", "review");
  expect((await admin.get(`${url}/give`)).status()).toBe(409);
  await send("post", `/api/engagements/${engagement}/status`, { status: "active" });
  await page.reload();
  await page.getByRole("button", { name: "Update inventory" }).click();
  const dialog = page.getByRole("dialog", { name: "Update the inventory" });
  // What was copied isn't offered: not the team and the environment, and of the tags only the new one.
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await expect(dialog.getByRole("checkbox", { name: "Add tags: Payments", exact: true })).toBeChecked();
  await expect(dialog).not.toContainText(teams.first);
  await dialog.getByRole("button", { name: "Update inventory" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await db.InventoryAsset.first({ id: portal }))!.tags.toSorted()).toEqual(["Payments", "Web"]);

  // A tester suggests, and the inventory moves on before anybody answers. The late answer changes nothing.
  await send("patch", url, { do: "write", target: host.target, field: "environment", value: "Test" });
  const sent = await tester.post(`${url}/give`, { data: { targets: [{ target: host.target, fields: ["environment"] }] } });
  expect(await sent.json()).toMatchObject({ changed: 0, waiting: 1 });
  expect(await environment()).toBe("Production");
  const asked = async () => ((await (await admin.get(`/api/inventory/review/ids?customer=${aster}`)).json()) as { items: { id: string; mark: string }[] }).items[0]!;
  const { id: question, mark } = await asked();
  const accept = (as: string) => admin.post("/api/inventory/review/decide", { data: { customer: aster, items: [{ id: question, mark: as }], decision: { do: "accept" } } });
  await says("plugin", "ServiceNow", aster, hours(0), { team: teams.first, environment: "Staging", tags: ["Web"] });
  expect(await (await accept(mark)).json()).toMatchObject({ outcomes: [{ id: question, error: "changed" }] });
  expect(await environment()).toBe("Staging");
  // Nor does one count once the engagement may not give anything any more.
  const { mark: later } = await asked();
  await rules("engagements", "off");
  expect(await (await accept(later)).json()).toMatchObject({ outcomes: [{ id: question, state: "outdated" }] });
  expect(await environment()).toBe("Staging");
  await rules("engagements", "review");

  // The engagement can say no for itself.
  await send("patch", `/api/engagements/${engagement}`, { gives: { findings: true, engagement: false, fields: [] } });
  expect((await admin.get(`${url}/give`)).status()).toBe(409);
});
