import { randomBytes } from "node:crypto";
import { expect, expectNoHorizontalOverflow, isMobile, test } from "./fixtures";
import { apiAs } from "./helpers";

// Uploads are stored encrypted; what people get back is what was uploaded.

test("an uploaded screenshot comes back as it was, and only to who may see it", async ({ playwright, baseURL }) => {
  const [tester, owner] = [await apiAs(playwright, baseURL!, "tester"), await apiAs(playwright, baseURL!, "owner")];
  // The start of a PNG of 1 × 1, and something to recognise it by.
  const picture = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex"), randomBytes(300_000)]);
  const upload = async () => {
    const r = await tester.post("/api/assets", { multipart: { kind: "evidence", file: { name: "screen.png", mimeType: "image/png", buffer: picture } } });
    expect(r.status()).toBe(200);
    return (await r.json()) as { id: string; url: string };
  };
  const first = await upload();
  const back = await tester.get(first.url);
  expect(back.headers()["content-length"]).toBe(String(picture.length));
  expect((await back.body()).equals(picture)).toBe(true);
  // The browser asks every time, so it is gone with the session. It isn't sent again.
  const { etag, "cache-control": keep } = back.headers();
  expect(keep).toBe("private, no-cache");
  expect((await tester.get(first.url, { headers: { "if-none-match": etag! } })).status()).toBe(304);
  expect((await owner.get(first.url, { headers: { "if-none-match": etag! } })).status()).toBe(404);
  expect((await upload()).id, "the same picture is kept once").toBe(first.id);
  expect((await owner.get(first.url)).status()).toBe(404);
  await tester.dispose();
  await owner.dispose();
});

test("the status page says when files still have to move to the bucket, and how to do it", async ({ page }) => {
  let moveFiles: string | null = "pnpm files:move";
  await page.route("**/api/status", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), moveFiles } });
  });
  const open = async () => {
    // Through the app, so the browser asks for the readings.
    await page.goto("/settings/webhooks");
    if (isMobile(page)) {
      await page.getByRole("combobox").first().click();
      await page.getByRole("option", { name: "Status", exact: true }).click();
    } else await page.getByRole("link", { name: "Status", exact: true }).click();
    await expect(page.getByRole("heading", { name: "File storage" })).toBeVisible();
  };
  const storage = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "File storage" }) });
  await open();
  await expect(storage).toContainText("instead of the bucket");
  await expect(storage.getByText("pnpm files:move")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  moveFiles = null;
  await open();
  await expect(storage.getByText("pnpm files:move")).toHaveCount(0);
});
