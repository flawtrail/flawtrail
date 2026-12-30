import type { APIRequestContext, Page } from "@playwright/test";
import { closeDb, db } from "@flawtrail/db";
import { byHand, takeIn } from "@flawtrail/db/inventory";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { seedAdmin } from "./env";
import { apiAs } from "./helpers";
import { BLACK, editor, look, paint, stored } from "./picture-helpers";

// Screenshots of an asset: two of the same page at two times and one of a service, compared, one of them blacked out and
// given to a finding. What counts is what each person gets to download afterwards.

type Item = { id: string; caption: string; copy: string; redacted: boolean; service: { id: string; port: number } | null; sentTo: { id: string }[] };
const SECRET = [{ text: "Password: Winter-2026", x: 60, y: 110 }];
/** Around the password in SECRET. */
const PASSWORD = { x: 195, y: 85, width: 185, height: 35 };

test.afterAll(() => closeDb());

async function start(admin: APIRequestContext) {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 90 + 10)}`;
  const post = async (path: string, data: unknown) => {
    const r = await admin.post(path, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return (await r.json()) as { id: string };
  };
  const customer = (await post("/api/customers", { name: `Aster ${stamp}`, key: `A${stamp.slice(-6)}` })).id;
  const { results } = await takeIn(db, {
    source: await byHand(db),
    customerId: customer,
    assets: [{ type: "ip", value: "192.0.2.24", services: [{ port: 443, name: "https" }, { port: 8443, name: "https" }] }],
    byId: null,
    held: true,
  });
  const engagement = (await post("/api/engagements", { title: `Portal ${stamp}`, customerId: customer, type: "web_app" })).id;
  const finding = (await post(`/api/engagements/${engagement}/findings`, { title: `Reset link can be used twice ${stamp}` })).id;
  return { customer, asset: results[0]!.assetId!, engagement, finding, stamp };
}
const itemsOf = async (api: APIRequestContext, asset: string) => ((await (await api.get(`/api/inventory/assets/${asset}/images`)).json()) as { items: Item[] }).items;
const pictureOf = (api: APIRequestContext, id: string, q = "") => api.get(`/api/inventory/images/${id}/picture${q}`);
/** Before anything was blacked out. */
const originalOf = (api: APIRequestContext, id: string) => api.get(`/api/inventory/images/${id}/original`);
const send = async (api: APIRequestContext, asset: string, file: Buffer, about: Record<string, unknown>) => {
  const r = await api.post(`/api/inventory/assets/${asset}/images`, { multipart: { file: { name: "shot.png", mimeType: "image/png", buffer: file }, about: JSON.stringify(about) } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { id: string }).id;
};
const paste = (page: Page, file: Buffer, name: string) =>
  page.evaluate(
    ({ base64, name }) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type: "image/png" }));
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { base64: file.toString("base64"), name },
  );

test("screenshots of an asset: added, compared, blacked out and given to a finding", async ({ page, playwright, baseURL }) => {
  const [admin, tester, owner] = await Promise.all([apiAs(playwright, baseURL!, "admin"), apiAs(playwright, baseURL!, "tester"), apiAs(playwright, baseURL!, "owner")]);
  const { asset, engagement, finding } = await start(admin);
  const [before, after, service] = [await paint(page, 900, 500, { lines: [{ text: "Sign in", x: 60, y: 110 }] }), await paint(page, 900, 500, { lines: SECRET }), await paint(page, 900, 500, { lines: [{ text: "Status", x: 60, y: 110 }] })];

  await page.goto(`/inventory/${asset}?tab=screenshots`);
  await expect(page.getByText("No screenshots yet")).toBeVisible();
  const shown = page.getByRole("region", { name: "Screenshots" }).getByRole("button", { name: /^Open / });
  // Pasting anywhere on the page opens the form with the picture in it.
  const form = page.getByRole("dialog", { name: "Add screenshot" });
  const add = async (file: Buffer, name: string, port?: string) => {
    await paste(page, file, name);
    await expect(form.getByRole("textbox", { name: "Caption" })).toHaveValue(name.replace(".png", "").replaceAll("-", " "));
    if (port) {
      await form.getByRole("combobox", { name: "About" }).click();
      await page.getByRole("option", { name: new RegExp(`^${port}/tcp`) }).click();
    }
    await form.getByRole("button", { name: "Add screenshot" }).click();
    await expect(form).toHaveCount(0);
  };
  await add(before, "Customer-portal.png");
  await add(after, "Customer-portal.png");
  await add(service, "Service-status.png", "8443");
  await expect(shown, "a new one keeps the others").toHaveCount(3);
  const items = await itemsOf(admin, asset);
  expect(items.map((i) => i.service?.port ?? null).sort()).toEqual([8443, null, null]);
  const secret = (await Promise.all(items.map(async (i) => ((await (await pictureOf(admin, i.id)).body()).equals(after) ? i.id : null)))).find(Boolean)!;
  await expectNoHorizontalOverflow(page);

  // Only what is about one service.
  await page.getByRole("combobox", { name: "Service" }).click();
  await page.getByRole("option", { name: /^8443\/tcp/ }).click();
  await expect(shown).toHaveCount(1);
  await page.getByRole("combobox", { name: "Service" }).click();
  await page.getByRole("option", { name: "All services" }).click();

  // The two of the same page are what comparing starts with.
  await page.getByRole("button", { name: "Compare" }).click();
  const compare = page.getByRole("dialog", { name: "Compare screenshots" });
  await expect(compare.getByRole("img", { name: "Customer portal" })).toHaveCount(2);
  const [left, right] = await compare.getByRole("img").evaluateAll((all) => (all as HTMLImageElement[]).map((i) => i.src));
  expect(left).not.toBe(right);
  await page.keyboard.press("Escape");
  await expect(compare).toHaveCount(0);

  // The arrow keys go through them.
  const at = items.findIndex((i) => i.id === secret);
  await shown.first().click();
  const viewer = page.getByRole("dialog").filter({ hasText: "1 of 3" });
  await expect(viewer).toBeVisible();
  for (let i = 0; i < at; i++) await page.keyboard.press("ArrowRight");
  await expect(page.getByText(`${at + 1} of 3`)).toBeVisible();

  // Blacked out: everybody gets the copy, and the original is for those who may see it.
  await page.getByRole("dialog").getByRole("button", { name: "Black out" }).click();
  const e = await editor(page);
  await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
  await expect(e.marks).toHaveCount(1);
  await e.dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(e.dialog).toHaveCount(0);
  const inside = [{ x: PASSWORD.x + 4, y: PASSWORD.y + 4, width: PASSWORD.width - 8, height: PASSWORD.height - 8 }];
  const colors = async (file: Buffer) => (await look(page, file, inside)).areas[0]!.colors;
  for (const [who, api] of [["admin", admin], ["tester", tester]] as const) for (const q of ["", "?w=1600", "?download=1"]) expect(await colors(await (await pictureOf(api, secret, q)).body()), `${who} ${q}`).toEqual([BLACK]);
  expect((await colors(await (await originalOf(admin, secret)).body())).length, "the original is still there").toBeGreaterThan(5);
  expect((await originalOf(tester, secret)).status(), "may not see originals").toBe(403);
  // A picture somewhere else in the app can't write down that somebody opened it.
  expect((await admin.get(`/api/inventory/images/${secret}/original`, { headers: { "sec-fetch-dest": "image" } })).status()).toBe(403);
  for (const q of ["", "?w=1600"]) expect([403, 404], `owner ${q}`).toContain((await pictureOf(owner, secret, q)).status());
  expect([403, 404]).toContain((await originalOf(owner, secret)).status());

  // A copy for the finding, after looking at what goes.
  await shown.nth(at).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add to a finding" }).click();
  const share = page.getByRole("dialog", { name: "Add to a finding" });
  await expect(share.getByText("This is the blacked-out copy. The original isn't shared.")).toBeVisible();
  await expect(share.getByRole("button", { name: "Add to finding" })).toBeDisabled();
  await share.getByRole("button", { name: "Find a finding" }).click();
  await page.getByRole("option", { name: /Reset link can be used twice/ }).click();
  await share.getByRole("button", { name: "Add to finding" }).click();
  await expect(page.getByText("Added to the finding")).toBeVisible();
  const evidence = ((await (await admin.get(`/api/findings/${finding}`)).json()) as { evidence: { assetId: string; internal: boolean }[] }).evidence;
  expect(evidence).toHaveLength(1);
  expect(evidence[0]!.internal, "not in the report before somebody says so").toBe(true);
  expect(await colors(await stored(admin, evidence[0]!.assetId))).toEqual([BLACK]);
  expect((await itemsOf(admin, asset)).find((i) => i.id === secret)!.sentTo.map((f) => f.id)).toEqual([finding]);

  // Deleting it takes neither the finding's copy nor the other screenshots.
  await shown.nth(at).click();
  await page.getByRole("dialog").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete screenshot" }).click();
  await page.getByRole("dialog", { name: "Delete this screenshot?" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Screenshot deleted")).toBeVisible();
  expect((await pictureOf(admin, secret)).status()).toBe(404);
  expect(await colors(await stored(admin, evidence[0]!.assetId))).toEqual([BLACK]);
  const rest = await itemsOf(admin, asset);
  expect(rest).toHaveLength(2);
  for (const i of rest) expect((await pictureOf(admin, i.id)).status()).toBe(200);
  await admin.delete(`/api/engagements/${engagement}`);
});

test("another caption leaves the time a screenshot was taken as it came", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { asset, engagement } = await start(admin);
  const taken = "2026-12-01T08:09:10.123Z";
  await send(admin, asset, await paint(page, 400, 300), { caption: "Portal", capturedAt: taken });
  await page.goto(`/inventory/${asset}?tab=screenshots`);
  await page.getByRole("region", { name: "Screenshots" }).getByRole("button", { name: /^Open / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Edit screenshot" });
  await form.getByRole("textbox", { name: "Caption" }).fill("Customer portal");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  const now = async () => (await itemsOf(admin, asset))[0] as Item & { capturedAt: string };
  await expect.poll(async () => (await now()).caption).toBe("Customer portal");
  expect(new Date((await now()).capturedAt).toISOString()).toBe(taken);
  await admin.delete(`/api/engagements/${engagement}`);
});

test("what a screenshot may be, and who may add and share one", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The same answers whatever the window");
  const [admin, tester, owner] = await Promise.all([apiAs(playwright, baseURL!, "admin"), apiAs(playwright, baseURL!, "tester"), apiAs(playwright, baseURL!, "owner")]);
  const [one, other] = [await start(admin), await start(admin)];
  const file = await paint(page, 400, 300);
  const id = await send(tester, one.asset, file, { caption: "Portal" });
  expect(await send(tester, one.asset, file, { caption: "Portal" }), "the same picture is kept once").toBe(id);

  const post = (api: APIRequestContext, name: string, mimeType: string, buffer: Buffer) => api.post(`/api/inventory/assets/${one.asset}/images`, { multipart: { file: { name, mimeType, buffer }, about: "{}" } });
  expect((await post(owner, "a.png", "image/png", file)).status()).toBeGreaterThanOrEqual(403);
  expect((await post(admin, "a.png", "image/png", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"))).status(), "what it is counts, not what it is called").toBe(415);
  const huge = Buffer.from(file);
  huge.writeUInt32BE(30_000, 16);
  huge.writeUInt32BE(30_000, 20);
  expect((await post(admin, "a.png", "image/png", huge)).ok(), "too many pixels to open").toBe(false);

  // Not to a finding of another customer, and not before somebody has looked at it.
  const share = (findingId: string, checked: boolean) => admin.post(`/api/inventory/images/${id}/share`, { data: { findingId, checked, copy: "" } });
  expect((await share(other.finding, true)).ok()).toBe(false);
  expect((await share(one.finding, false)).status()).toBe(400);
  expect((await share(one.finding, true)).ok()).toBe(true);
  // The general address for files doesn't give it to anybody.
  const row = await db.InventoryImage.where({ id }).select("fileId").first();
  expect((await admin.get(`/api/assets/${row!.fileId}`)).status()).toBe(404);
});

test("people outside the team see the screenshots somebody shared, and never an original", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "The same answers whatever the window");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const [here, there] = [await start(admin), await start(admin)];
  const made = async (path: string, data: unknown, api = admin) => {
    const r = await api.post(path, { data });
    expect(r.ok(), await r.text()).toBe(true);
    return (await r.json()) as { id: string };
  };
  const role = (await made("/api/roles", { name: `Sees assets ${here.stamp}`, permissions: ["inventory.view_all"] })).id;
  const { password } = seedAdmin();
  const signIn = async (customer: string, who: string) => {
    const email = `${who}-${here.stamp}@images.example`;
    const { id } = await made("/api/users", { email, name: who, roleId: role, password, customerId: customer });
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
    await made("/api/auth/login", { email, password }, api);
    return { id, api };
  };
  const [customer, stranger] = [await signIn(here.customer, "Customer"), await signIn(there.customer, "Stranger")];
  const secret = await paint(page, 900, 500, { lines: SECRET });
  const [hidden, shared] = [await send(admin, here.asset, await paint(page, 400, 300), { caption: "Only ours" }), await send(admin, here.asset, secret, { caption: "Shared" })];
  try {
    expect(await itemsOf(customer.api, here.asset), "internal until somebody shares it").toEqual([]);
    for (const id of [hidden, shared]) for (const ask of [...["", "?w=1600", "?download=1"].map((q) => pictureOf(customer.api, id, q)), originalOf(customer.api, id)]) expect((await ask).ok()).toBe(false);

    const copy = await page.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
      const g = canvas.getContext("2d")!;
      g.drawImage(bitmap, 0, 0);
      g.fillRect(190, 80, 200, 50);
      return canvas.toDataURL("image/png").split(",")[1]!;
    }, secret.toString("base64"));
    const redact = await admin.post(`/api/inventory/images/${shared}/redacted`, { multipart: { file: { name: "copy.png", mimeType: "image/png", buffer: Buffer.from(copy, "base64") }, copy: "" } });
    expect(redact.ok(), await redact.text()).toBe(true);
    expect((await admin.patch(`/api/inventory/images/${shared}`, { data: { shared: true } })).ok()).toBe(true);

    const seen = await itemsOf(customer.api, here.asset);
    expect(seen.map((i) => i.id)).toEqual([shared]);
    // Nothing of the original: not its name or fingerprint either.
    const { createHash } = await import("node:crypto");
    expect(JSON.stringify(seen)).not.toContain(createHash("sha256").update(secret).digest("hex"));
    for (const q of ["", "?w=1600", "?download=1"]) {
      const r = await pictureOf(customer.api, shared, q);
      expect(r.status(), q).toBe(200);
      expect((await look(page, await r.body(), [{ x: 200, y: 88, width: 170, height: 30 }])).areas[0]!.colors, q).toEqual([BLACK]);
    }
    expect((await originalOf(customer.api, shared)).ok()).toBe(false);
    expect((await pictureOf(customer.api, hidden)).ok()).toBe(false);
    for (const id of [hidden, shared]) expect((await pictureOf(stranger.api, id)).ok(), "another customer").toBe(false);
    // They can't add, change or give away anything.
    expect((await customer.api.patch(`/api/inventory/images/${shared}`, { data: { caption: "Mine" } })).ok()).toBe(false);
    expect((await customer.api.delete(`/api/inventory/images/${shared}`)).ok()).toBe(false);

    expect((await admin.patch(`/api/inventory/images/${shared}`, { data: { shared: false } })).ok()).toBe(true);
    expect((await pictureOf(customer.api, shared)).ok(), "no longer shared").toBe(false);
  } finally {
    for (const p of [customer, stranger]) await admin.patch(`/api/users/${p.id}`, { data: { active: false } });
  }
});
