import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { db, and, closeDb, count, holds, there } from "@flawtrail/db";
import { storageFor } from "./env";
import { expect, expectNoHorizontalOverflow, hydrated, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";
import { BLACK, editor, look, paint, stored, upload } from "./picture-helpers";

// Blacking out and marking up a screenshot. What counts is what is stored
// afterwards, so these tests download it and read its pixels.

type Evidence = { id: string; assetId: string; kind: string };
const SECRET = [{ text: "Password: Winter-2026", x: 60, y: 110 }];
/** Around the password in SECRET. */
const PASSWORD = { x: 195, y: 85, width: 185, height: 35 };

test.afterAll(() => closeDb());

/** A finding of our own in an engagement that is being tested. */
async function finding(admin: APIRequestContext, evidence: { assetId: string; caption?: string; internal?: boolean }[] = []): Promise<string> {
  const engagement = (await engagementIds(admin))["PT-26-016"];
  const r = await admin.post(`/api/engagements/${engagement}/findings`, { data: { title: `Picture e2e ${Date.now()}`, evidence: evidence.map((e) => ({ kind: "image", ...e })) } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { id: string }).id;
}
const evidenceOf = async (api: APIRequestContext, id: string) => ((await (await api.get(`/api/findings/${id}`)).json()) as { evidence: Evidence[] }).evidence;

async function openEditor(page: Page, id: string) {
  await page.goto(`/findings/${id}`);
  await page.getByRole("button", { name: "Evidence actions" }).first().click();
  await page.getByRole("menuitem", { name: "Black out or mark up…" }).click();
  return editor(page);
}

test("what is blacked out is gone, and so is the original", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const file = await paint(page, 900, 500, { lines: SECRET });
  const original = await upload(admin, file);
  const id = await finding(admin, [{ assetId: original, caption: "The login page" }]);
  try {
    const e = await openEditor(page, id);
    await expect(e.dialog.getByRole("button", { name: "Black out", exact: true }), "the first tool").toHaveAttribute("aria-pressed", "true");
    await expect(e.dialog.getByText("Saving permanently deletes the original.")).toBeVisible();
    await expect(e.dialog.getByRole("button", { name: "Replace the picture" })).toBeDisabled();
    await expectNoHorizontalOverflow(page);
    await e.drag(PASSWORD.x + 0.4, PASSWORD.y + 0.4, PASSWORD.x + PASSWORD.width - 0.4, PASSWORD.y + PASSWORD.height - 0.4);
    await expect(e.marks).toHaveCount(1);
    // Whole pixels, as they will be saved.
    const [, w, h, x, y] = /(\d+) by (\d+) pixels at (\d+), (\d+)/.exec((await e.mark(1).getAttribute("aria-label"))!)!.map(Number);
    expect(Math.abs(x! - PASSWORD.x) + Math.abs(y! - PASSWORD.y)).toBeLessThan(8);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(page.getByText("Picture replaced")).toBeVisible();
    await expect(e.dialog).toHaveCount(0);

    const [now] = await evidenceOf(admin, id);
    expect(now!.assetId).not.toBe(original);
    const saved = await stored(admin, now!.assetId);
    const under = { x: x!, y: y!, width: w!, height: h! };
    const around = [
      { x: 0, y: 0, width: 900, height: y! },
      { x: 0, y: y! + h!, width: 900, height: 500 - y! - h! },
      { x: 0, y: y!, width: x!, height: h! },
      { x: x! + w!, y: y!, width: 900 - x! - w!, height: h! },
    ];
    const [before, after] = [await look(page, file, [under, ...around]), await look(page, saved, [under, ...around])];
    expect([after.width, after.height]).toEqual([900, 500]);
    expect(before.areas[0]!.colors.length, "there was something there").toBeGreaterThan(5);
    expect(after.areas[0]!.colors, "every pixel is black, up to the edge").toEqual([BLACK]);
    expect(after.areas.slice(1), "and nothing else changed").toEqual(before.areas.slice(1));

    expect((await admin.get(`/api/assets/${original}`)).status()).toBe(404);
    // A browser that still has a copy asks before it shows it.
    const answer = await admin.get(`/api/assets/${now!.assetId}`);
    expect(answer.headers()["cache-control"]).toBe("private, no-cache");
    const again = (asset: string) => admin.get(`/api/assets/${asset}`, { headers: { "if-none-match": `"${asset}"` } });
    expect([(await again(now!.assetId)).status(), (await again(original)).status()]).toEqual([304, 404]);
    expect(await count(db.Asset.where({ id: original }))).toBe(0);
    await expect(page.getByRole("img", { name: "The login page" }).first()).toHaveAttribute("src", new RegExp(now!.assetId));
    const activity = (await (await admin.get(`/api/findings/${id}/activity`)).json()) as { items: { action: string; metadata?: unknown }[] };
    const event = activity.items.find((a) => a.action === "marked_picture")!;
    expect(event).toBeTruthy();
    expect(JSON.stringify(event)).not.toMatch(/black|blur|password/i);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a blur tells nothing but a rough colour", async ({ page, playwright, baseURL }) => {
  test.skip(isMobile(page), "ten lines this close together take a mouse");
  const admin = await apiAs(playwright, baseURL!, "admin");
  // Ten passwords of the same length in the same letters, one below the other.
  const words = ["Winter-2026!x", "Qp7#rtLm92vKs", "correcthorse1", "Sommer.2027?a", "zXcV98!bnM43q", "Hunter2Hunter", "9f8e7d6c5b4a3", "Trondheim#451", "letmein-now88", "K3yst0ne-Arch"];
  const file = await paint(page, 700, 520, { lines: words.map((text, i) => ({ text, x: 60, y: 60 + i * 48 })) });
  const id = await finding(admin, [{ assetId: await upload(admin, file) }]);
  try {
    const e = await openEditor(page, id);
    await page.keyboard.press("l");
    await expect(e.dialog).toHaveAccessibleDescription(/Use Black out for passwords/);
    for (const i of words.keys()) await e.drag(50, 34 + i * 48, 270, 72 + i * 48);
    await expect(e.marks).toHaveCount(10);
    const areas = [];
    for (const i of words.keys()) {
      const [, width, height, x, y] = /(\d+) by (\d+) pixels at (\d+), (\d+)/.exec((await e.mark(i + 1).getAttribute("aria-label"))!)!.map(Number);
      areas.push({ x: x!, y: y!, width: Math.min(width!, 218), height: Math.min(height!, 36) });
    }
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(e.dialog).toHaveCount(0);

    const saved = await stored(admin, (await evidenceOf(admin, id))[0]!.assetId);
    const [before, after] = [await look(page, file, areas), await look(page, saved, areas)];
    expect(new Set(before.areas.map((a) => a.pixels)).size, "ten different texts").toBe(10);
    for (const a of after.areas) expect(a.colors.every((c) => /^(\d+),\1,\1,255$/.test(c)), "grey and solid").toBe(true);
    // Averages of 16 steps: these ten end up as at most three pictures.
    expect(new Set(after.areas.map((a) => a.pixels)).size).toBeLessThanOrEqual(3);
    // No edge of a letter is left: over the whole area the grey hardly changes.
    for (const a of after.areas) {
      const greys = a.colors.map((c) => Number(c.split(",")[0]));
      expect(Math.max(...greys) - Math.min(...greys)).toBeLessThanOrEqual(34);
    }
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a crop keeps only its part of the picture, with the marks in it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const file = await paint(page, 900, 500, { lines: [...SECRET, { text: "Kari Eksempel", x: 60, y: 400 }] });
  const original = await upload(admin, file);
  const id = await finding(admin, [{ assetId: original, caption: "Cropped" }]);
  const placeOf = async (m: Locator) => {
    const [, width, height, x, y] = /(\d+) by (\d+) pixels at (\d+), (\d+)/.exec((await m.getAttribute("aria-label"))!)!.map(Number);
    return { x: x!, y: y!, width: width!, height: height! };
  };
  try {
    const e = await openEditor(page, id);
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await e.dialog.getByRole("button", { name: "Crop", exact: true }).click();
    await expect(e.dialog).toHaveAccessibleDescription(/Drag over the part to keep/);
    // The second one takes the place of the first.
    await e.drag(300, 200, 700, 450);
    await e.drag(20, 40, 640, 180);
    await expect(e.marks).toHaveCount(2);
    await expect(e.mark(2)).toHaveAccessibleName(/crop/);
    // With the tool still in hand it is moved from the middle, and one undo puts it back.
    const before = await placeOf(e.mark(2));
    await e.drag(500, 150, 540, 150);
    await expect.poll(async () => (await placeOf(e.mark(2))).x).toBeGreaterThan(before.x);
    await page.keyboard.press("Control+z");
    const [black, kept] = [await placeOf(e.mark(1)), await placeOf(e.mark(2))];
    expect(kept).toEqual(before);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(e.dialog).toHaveCount(0);

    const saved = await stored(admin, (await evidenceOf(admin, id))[0]!.assetId);
    const covered = { ...black, x: black.x - kept.x, y: black.y - kept.y };
    const below = { x: 0, y: covered.y + covered.height, width: kept.width, height: kept.height - covered.y - covered.height };
    const [was, now] = [await look(page, file, [{ ...below, x: kept.x, y: kept.y + below.y }]), await look(page, saved, [covered, below])];
    expect([now.width, now.height]).toEqual([kept.width, kept.height]);
    expect(now.areas[0]!.colors).toEqual([BLACK]);
    expect(now.areas[1], "the rest of it as it was").toEqual(was.areas[0]);
    expect((await admin.get(`/api/assets/${original}`)).status()).toBe(404);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("marks can be undone, moved and deleted, and are not thrown away by accident", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await finding(admin, [{ assetId: await upload(admin, await paint(page, 800, 600, { lines: SECRET })) }]);
  try {
    const { title } = (await (await admin.get(`/api/findings/${id}`)).json()) as { title: string };
    await page.goto(`/findings?q=${encodeURIComponent(title)}`);
    await page.getByRole("link", { name: title }).first().click();
    await page.getByRole("button", { name: "Evidence actions" }).click();
    await page.getByRole("menuitem", { name: "Black out or mark up…" }).click();
    const e = await editor(page);
    await e.drag(100, 100, 300, 200);
    const place = () => e.mark(1).getAttribute("aria-label");
    const first = await place();
    // Drag it somewhere else, then make it larger by its corner.
    await e.drag(200, 150, 300, 250);
    await expect.poll(place).not.toBe(first);
    const [, w, h, x, y] = /(\d+) by (\d+) pixels at (\d+), (\d+)/.exec((await place())!)!.map(Number);
    await e.drag(x! + w!, y! + h!, x! + w! + 100, y! + h! + 50);
    await expect(e.marks).toHaveCount(1);
    expect(Number(/(\d+) by/.exec((await place())!)![1]) - w!).toBeGreaterThan(80);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect.poll(place).toBe(first);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(place).not.toBe(first);
    await e.dialog.getByRole("button", { name: "Undo" }).click();
    await page.keyboard.press("Control+y");
    await expect.poll(place).not.toBe(first);
    await e.mark(1).focus();
    await page.keyboard.press("Delete");
    await expect(e.marks).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(e.marks).toHaveCount(1);

    await page.keyboard.press("a");
    await page.keyboard.press("Escape");
    const ask = page.getByRole("dialog", { name: "Discard your changes?" });
    await expect(ask).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ask).toHaveCount(0);
    await expect(e.marks, "nothing was lost").toHaveCount(1);
    await page.mouse.click(4, 4);
    await expect(e.dialog, "a click beside it doesn't close it").toBeVisible();
    // Back asks as well, and the page behind stays where it was.
    await page.evaluate(() => history.back());
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Discard" }).click();
    await expect(e.dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Evidence actions" })).toHaveCount(1);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("works with the keyboard alone", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await finding(admin, [{ assetId: await upload(admin, await paint(page, 800, 600)) }]);
  try {
    await page.goto(`/findings/${id}`);
    await page.getByRole("button", { name: "Evidence actions" }).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Black out or mark up…" })).toBeVisible();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    const e = await editor(page);
    await expect(e.stage).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(e.mark(1)).toBeFocused();
    const place = async () => /(\d+) by (\d+) pixels at (\d+), (\d+)/.exec((await e.mark(1).getAttribute("aria-label"))!)!.slice(1).map(Number) as [number, number, number, number];
    const at = await place();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Control+ArrowLeft");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Shift+ArrowRight");
    const [w, h, x, y] = await place();
    expect([w > at[0], h, x, y < at[1 + 2]]).toEqual([true, at[1], at[2] - 5, true]);
    // An arrow as well, then back to the first mark with Tab.
    await page.keyboard.press("Escape");
    await expect(e.stage).toBeFocused();
    await page.keyboard.press("a");
    await page.keyboard.press("Enter");
    await expect(e.mark(2)).toBeFocused();
    await expect(e.mark(2)).toHaveAttribute("aria-label", /arrow pointing at/);
    await page.keyboard.press("Shift+Tab");
    await expect(e.mark(1)).toBeFocused();
    await page.keyboard.press("Control+Enter");
    await expect(e.dialog).toHaveCount(0);
    const saved = await look(page, await stored(admin, (await evidenceOf(admin, id))[0]!.assetId), [{ x, y: y + h - 8, width: 8, height: 8 }, { x: 0, y: 0, width: 800, height: 600 }]);
    expect(saved.areas[0]!.colors).toEqual([BLACK]);
    expect(saved.areas[1]!.colors, "the arrow is red").toContain("232,55,44,255");
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("works with clicks alone, for whoever can't drag", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await finding(admin, [{ assetId: await upload(admin, await paint(page, 800, 600)) }]);
  try {
    const e = await openEditor(page, id);
    const box = (await e.stage.locator("img").boundingBox())!;
    const press = (x: number, y: number) => page.mouse.click(box.x + box.width * x, box.y + box.height * y, { delay: 100 });
    await press(0.25, 0.25);
    await expect(e.marks).toHaveCount(0);
    await press(0.5, 0.5);
    await expect(e.marks).toHaveCount(1);
    await expect(e.mark(1)).toHaveAttribute("aria-label", /(199|200|201) by (149|150|151) pixels at (199|200|201), (149|150|151)/);
    // A click on a mark chooses it, and Escape takes a start back.
    await press(0.8, 0.8);
    await page.keyboard.press("Escape");
    await press(0.4, 0.4);
    await expect(e.marks).toHaveCount(1);
    await expect(e.mark(1)).toHaveAttribute("aria-pressed", "true");
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("works by touch, and two fingers zoom", async ({ page, playwright, baseURL }) => {
  test.skip(!isMobile(page), "a phone");
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await finding(admin, [{ assetId: await upload(admin, await paint(page, 1200, 800, { lines: SECRET })) }]);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  try {
    const e = await openEditor(page, id);
    const before = (await e.stage.locator("img").boundingBox())!.width;
    // Two fingers apart around the password: it gets larger, and no mark is left behind.
    const c = await e.point(290, 100);
    await touch("touchStart", { x: c.x - 20, y: c.y });
    await touch("touchStart", { x: c.x - 20, y: c.y }, { x: c.x + 20, y: c.y });
    for (const d of [30, 40, 60]) await touch("touchMove", { x: c.x - d, y: c.y }, { x: c.x + d, y: c.y });
    await touch("touchEnd");
    await expect.poll(async () => (await e.stage.locator("img").boundingBox())!.width).toBeGreaterThan(before * 2);
    await expect(e.marks).toHaveCount(0);

    const [a, b] = [await e.point(PASSWORD.x, PASSWORD.y), await e.point(PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height)];
    await touch("touchStart", a);
    await touch("touchMove", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    await touch("touchMove", b);
    await touch("touchEnd");
    await expect(e.marks).toHaveCount(1);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).tap();
    await expect(e.dialog).toHaveCount(0);
    const inner = { x: PASSWORD.x + 4, y: PASSWORD.y + 4, width: PASSWORD.width - 8, height: PASSWORD.height - 8 };
    const saved = await look(page, await stored(admin, (await evidenceOf(admin, id))[0]!.assetId), [inner]);
    expect([saved.width, saved.height]).toEqual([1200, 800]);
    expect(saved.areas[0]!.colors).toEqual([BLACK]);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a photo comes out the right way up and without what the camera wrote into it", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const jpeg = await paint(page, 600, 400, { type: "image/jpeg" });
  // Exif that says "turn me a quarter" and where it was taken.
  const place = "Substation 7, Example Road 1\0";
  const tiff = Buffer.alloc(8 + 2 + 24 + 4 + place.length);
  tiff.write("MM\0*", 0, "latin1");
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  for (const [i, [tag, type, count]] of ([[0x010e, 2, place.length], [0x0112, 3, 1]] as const).entries()) {
    tiff.writeUInt16BE(tag, 10 + i * 12);
    tiff.writeUInt16BE(type, 12 + i * 12);
    tiff.writeUInt32BE(count, 14 + i * 12);
  }
  tiff.writeUInt32BE(38, 18);
  tiff.writeUInt16BE(6, 30);
  tiff.write(place, 38, "latin1");
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(tiff.length + 8, 2);
  const photo = Buffer.concat([jpeg.subarray(0, 2), head, Buffer.from("Exif\0\0", "latin1"), tiff, jpeg.subarray(2)]);
  const id = await finding(admin, [{ assetId: await upload(admin, photo, "photo.jpg", "image/jpeg") }]);
  try {
    const e = await openEditor(page, id);
    await e.drag(20, 20, 120, 120);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(e.dialog).toHaveCount(0);
    const bytes = await stored(admin, (await evidenceOf(admin, id))[0]!.assetId);
    expect(bytes.includes("Exif") || bytes.includes("Substation")).toBe(false);
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    // Turned: the green edge on top of the right half is now on the right of the lower half.
    const saved = await look(page, bytes, [{ x: 392, y: 500, width: 1, height: 1 }, { x: 392, y: 100, width: 1, height: 1 }, { x: 40, y: 40, width: 60, height: 60 }]);
    expect([saved.width, saved.height]).toEqual([400, 600]);
    const rgb = (i: number) => saved.areas[i]!.colors[0]!.split(",").map(Number);
    expect(rgb(0)[1]! - rgb(0)[0]!, "green").toBeGreaterThan(60);
    expect(Math.min(...rgb(1)), "white").toBeGreaterThan(240);
    expect(saved.areas[2]!.colors).toEqual([BLACK]);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("says what it can't do with moving, broken and enormous pictures", async ({ page, problems, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const id = await finding(admin);
  const frame = "21f904000a0000002c000000000100010000020244010" + "0";
  const gif = Buffer.from(`474946383961010001008000000000000000ff${frame}${frame}3b`, "hex");
  try {
    await page.goto(`/findings/${id}`);
    const choose = async (name: string, mimeType: string, buffer: Buffer) => {
      await page.getByRole("region", { name: "Evidence" }).getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("menuitem", { name: /^Screenshot/ }).click();
      await page.locator("form input[type=file]").setInputFiles({ name, mimeType, buffer });
      await page.getByRole("button", { name: "Black out or mark up" }).click();
      return page.getByRole("dialog", { name: "Black out or mark up" });
    };
    const done = async () => {
      await page.getByRole("dialog", { name: "Black out or mark up" }).getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.locator("form").getByRole("button", { name: "Cancel" }).click();
    };
    await expect((await choose("moves.gif", "image/gif", gif)).getByText("This picture is animated. If you edit it, only the first frame is kept.")).toBeVisible();
    await done();
    await expect((await choose("broken.png", "image/png", Buffer.from("not a picture"))).getByRole("alert")).toContainText("can't open that picture");
    await done();
    // Chrome looks at a broken picture once more by itself, which the page's policy refuses.
    expect(problems.splice(0).filter((p) => !/Connecting to 'blob:/.test(p))).toEqual([]);
    // One colour, so that the file is small: 24000 × 6000 is more than 100 million pixels.
    const wide = await paint(page, 24_000, 6_000);
    await expect((await choose("wide.png", "image/png", wide)).getByRole("alert")).toContainText("24000 × 6000 pixels");
    await done();
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a new screenshot is blacked out before anything is uploaded", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const file = await paint(page, 900, 500, { lines: SECRET });
  const inner = { x: PASSWORD.x + 4, y: PASSWORD.y + 4, width: PASSWORD.width - 8, height: PASSWORD.height - 8 };
  const sent: string[] = [];
  page.on("request", (r) => r.method() === "POST" && /\/api\/assets$/.test(r.url()) && sent.push(r.url()));
  const title = `Shot in the inbox (e2e ${Date.now()})`;
  const id = await finding(admin);
  try {
    // On a finding: dropped on the page, it waits in the form.
    await page.goto(`/findings/${id}`);
    await page.locator("body").evaluate((el, base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "login.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, file.toString("base64"));
    await page.getByRole("button", { name: "Black out or mark up" }).click();
    let e = await editor(page);
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await e.dialog.getByRole("button", { name: "Use this picture" }).click();
    await expect(e.dialog).toHaveCount(0);
    expect(sent, "nothing left the browser yet").toEqual([]);
    await page.locator("form").getByRole("button", { name: /^(Add|Save)/ }).last().click();
    await expect(page.getByText("Evidence added.")).toBeVisible();
    expect(sent).toHaveLength(1);
    const [added] = await evidenceOf(admin, id);
    expect((await look(page, await stored(admin, added!.assetId), [inner])).areas[0]!.colors).toEqual([BLACK]);

    // In a report to the inbox, with that dialog still open behind.
    await page.goto("/findings");
    await page.getByRole("button", { name: "New finding" }).click();
    const report = page.getByRole("dialog", { name: "New finding" });
    await report.getByLabel("Title").fill(title);
    await report.locator("input[type=file]").setInputFiles({ name: "login.png", mimeType: "image/png", buffer: file });
    await report.getByRole("button", { name: "Black out or mark up login.png" }).click();
    e = await editor(page);
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await page.keyboard.press("Control+Enter");
    await expect(e.dialog).toHaveCount(0);
    await expect(report.getByLabel("Title")).toHaveValue(title);
    expect(sent).toHaveLength(1);
    await expectNoHorizontalOverflow(page);
    await report.getByRole("button", { name: "Send to the inbox" }).click();
    await expect(page.getByText("Sent to the inbox")).toBeVisible();
    expect(sent).toHaveLength(2);
    const item = there(await db.InboxItem.where({ title }).include("evidence").first());
    expect((await look(page, await stored(admin, item.evidence[0]!.assetId!), [inner])).areas[0]!.colors).toEqual([BLACK]);
  } finally {
    await db.InboxItem.where({ title }).deleteAndCount();
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a picture on its way into a text can be blacked out first", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const file = await paint(page, 900, 500, { lines: SECRET });
  const id = await finding(admin);
  const uploads: string[] = [];
  page.on("response", async (r) => {
    if (r.request().method() === "POST" && /\/api\/assets$/.test(r.url())) uploads.push(((await r.json()) as { id: string }).id);
  });
  try {
    await page.goto(`/findings/${id}`);
    const text = page.locator(".ProseMirror").first();
    const paste = async () => {
      await text.click();
      await text.evaluate((el, base64) => {
        const data = new DataTransfer();
        data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], "login.png", { type: "image/png" }));
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      }, file.toString("base64"));
      return editor(page);
    };
    let e = await paste();
    await e.dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(e.dialog).toHaveCount(0);
    await expect(text.locator("figure"), "nothing is inserted").toHaveCount(0);
    expect(uploads).toEqual([]);

    e = await paste();
    await expect(e.dialog.getByRole("button", { name: "Insert" }), "as it is: one press of Enter").toBeFocused();
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await e.dialog.getByRole("button", { name: "Insert" }).click();
    await expect(text.locator("figure img")).toBeVisible();
    await expect.poll(() => uploads.length).toBe(1);
    const inner = { x: PASSWORD.x + 4, y: PASSWORD.y + 4, width: PASSWORD.width - 8, height: PASSWORD.height - 8 };
    expect((await look(page, await stored(admin, uploads[0]!), [inner])).areas[0]!.colors).toEqual([BLACK]);
  } finally {
    await admin.delete(`/api/findings/${id}`);
    await admin.dispose();
  }
});

test("a delivered report keeps its picture, for the people who may read it and nobody else", async ({ page, playwright, baseURL }) => {
  const [admin, owner, tester, consultant] = await Promise.all((["admin", "owner", "tester", "consultant"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  const { items: systems } = (await (await owner!.get("/api/systems", { params: { mine: "1" } })).json()) as { items: { id: string }[] };
  const made = await admin!.post("/api/engagements", { data: { title: `Pictures ${Date.now()}`, type: "web_app", systemIds: [systems[0]!.id] } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id: engagement } = (await made.json()) as { id: string };
  const original = await upload(admin!, await paint(page, 640, 360, { lines: SECRET }));
  const add = async (title: string) => ((await (await admin!.post(`/api/engagements/${engagement}/findings`, { data: { title, systemId: systems[0]!.id, evidence: [{ kind: "image", assetId: original, caption: "Login" }] } })).json()) as { id: string }).id;
  try {
    there(await db.Engagement.where({ id: engagement }).updateFirst({ status: "reporting" }));
    const released = await add("In the report");
    there(await db.Finding.where({ id: released }).updateFirst({ state: "ready" }));
    const later = await add("Found afterwards");
    const r = await admin!.post(`/api/engagements/${engagement}/deliver`, { data: { versionLabel: "2.1", force: true } });
    expect(r.ok(), await r.text()).toBe(true);
    const status = async (api: APIRequestContext | undefined, asset = original) => (await api!.get(`/api/assets/${asset}`)).status();
    expect([await status(owner), await status(consultant)]).toEqual([200, 404]);

    // Who may not edit the finding is not offered it, and can't do it.
    const [item] = await evidenceOf(admin!, released);
    for (const api of [owner!, consultant!]) {
      expect([403, 404]).toContain((await api.get(`/api/evidence/${item!.id}/picture`)).status());
      expect([403, 404]).toContain((await api.post(`/api/evidence/${item!.id}/picture`, { data: { assetId: original, replaces: original } })).status());
    }

    const e = await openEditor(page, released);
    await expect(e.dialog.getByText("Report version 2.1 was delivered with this picture and still shows the original. The PDF can't be changed.")).toBeVisible();
    await expect(e.dialog.getByText(/The same picture is on .+F-?02/)).toBeVisible();
    await expect(e.dialog.getByText("Saving permanently deletes the original.")).toHaveCount(0);
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(page.getByText("Only report version 2.1 still shows the original.")).toBeVisible();

    const now = (await evidenceOf(admin!, released))[0]!.assetId;
    expect(now).not.toBe(original);
    expect((await evidenceOf(admin!, later))[0]!.assetId, "the same picture on the other finding").toBe(now);
    // The report as delivered still opens, picture included, for its readers only.
    const frozen = await (await owner!.get(`/api/print/${engagement}`, { params: { v: 1 } })).text();
    expect(frozen).toContain(original);
    expect(frozen).not.toContain(now);
    expect([await status(admin), await status(owner), await status(consultant)]).toEqual([200, 200, 404]);
    expect(await status(owner, now)).toBe(200);
    // Not on the uploader's word either: the tester has nothing to do with this engagement.
    const seesIt = (await tester!.get(`/api/engagements/${engagement}`)).status();
    expect(await status(tester)).toBe(seesIt === 200 ? 200 : 404);

    // An older window must not bring the original back.
    const stale = await admin!.post(`/api/evidence/${item!.id}/picture`, { data: { assetId: original, replaces: original } });
    expect(stale.status()).toBe(409);
    // Somebody else's upload can't be put there.
    const theirs = await upload(tester!, await paint(page, 50, 50));
    expect((await admin!.post(`/api/evidence/${item!.id}/picture`, { data: { assetId: theirs, replaces: now } })).status()).toBeGreaterThanOrEqual(400);
    expect((await admin!.delete(`/api/assets/${theirs}`)).status(), "only whoever uploaded it").toBe(404);
    expect((await tester!.delete(`/api/assets/${theirs}`)).status()).toBe(200);
    expect((await admin!.delete(`/api/assets/${now}`)).status(), "it is in use").toBe(404);
  } finally {
    await db.Job.where((j) => and(j.type.eq("pdf"), holds(j.payload, { engagementId: engagement }))).deleteAndCount();
    await db.Engagement.where({ id: engagement }).deleteAndCount();
    await Promise.all([admin, owner, tester, consultant].map((a) => a!.dispose()));
  }
});

test("the report in the inbox gets the new picture too", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const tester = await apiAs(playwright, baseURL!, "tester");
  const title = `Accepted with a picture (e2e ${Date.now()})`;
  const original = await upload(tester, await paint(page, 640, 360, { lines: SECRET }));
  const { id: item } = (await (await tester.post("/api/inbox", { data: { title, evidence: [{ kind: "image", assetId: original }] } })).json()) as { id: string };
  let id = "";
  try {
    const accepted = await admin.post(`/api/inbox/${item}/accept`, { data: { engagementId: (await engagementIds(admin))["PT-26-016"] } });
    expect(accepted.ok(), await accepted.text()).toBe(true);
    id = (there(await db.InboxItem.where({ id: item }).include("finding").first())).finding!.id;
    const e = await openEditor(page, id);
    await e.drag(PASSWORD.x, PASSWORD.y, PASSWORD.x + PASSWORD.width, PASSWORD.y + PASSWORD.height);
    await e.dialog.getByRole("button", { name: "Replace the picture" }).click();
    await expect(page.getByText("The original is deleted.")).toBeVisible();
    const now = (await evidenceOf(admin, id))[0]!.assetId;
    expect((there(await db.InboxEvidence.first({ itemId: item }))).assetId).toBe(now);
    expect((await tester.get(`/api/assets/${original}`)).status()).toBe(404);
    expect((await tester.get(`/api/assets/${now}`)).status()).toBe(200);
  } finally {
    if (id) await admin.delete(`/api/findings/${id}`);
    await db.InboxItem.where({ id: item }).deleteAndCount();
    await admin.dispose();
    await tester.dispose();
  }
});

test("system owners see the picture but nothing to change it with", async ({ browser, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { items } = (await (await owner.get("/api/findings")).json()) as { items: { id: string; status: string }[] };
  const id = items.find((f) => f.status === "open" || f.status === "in_progress")!.id;
  const context = await browser.newContext({ storageState: storageFor("owner"), baseURL });
  const page = await context.newPage();
  const assetId = await upload(admin, await paint(page, 640, 360, { lines: SECRET }));
  const added = await admin.post(`/api/findings/${id}/evidence`, { data: { kind: "image", assetId, caption: "Owner sees this" } });
  expect(added.ok(), await added.text()).toBe(true);
  const mine = (await evidenceOf(admin, id)).find((e) => e.assetId === assetId)!;
  try {
    await page.goto(`/findings/${id}`);
    await hydrated(page);
    await page.getByRole("button", { name: "Enlarge Owner sees this" }).click();
    await expect(page.getByRole("dialog").getByRole("img", { name: "Owner sees this" })).toBeVisible();
    await expect(page.getByRole("button", { name: /black out/i })).toHaveCount(0);
    expect((await owner.post(`/api/evidence/${mine.id}/picture`, { data: { assetId, replaces: assetId } })).status()).toBe(403);
  } finally {
    await admin.delete(`/api/evidence/${mine.id}`);
    await context.close();
    await admin.dispose();
    await owner.dispose();
  }
});
