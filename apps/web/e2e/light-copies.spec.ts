import type { APIRequestContext, Page } from "@playwright/test";
import { drawAgain } from "@flawtrail/core";
import { prisma } from "@flawtrail/db";
import { expect, test } from "./fixtures";
import { apiAs } from "./helpers";
import { upload } from "./picture-helpers";

// A finding shows light copies of large screenshots, and opens the originals. The worker
// draws the copies, so these wait for it. Then what drawing a picture again does to it.

test.afterAll(() => prisma.$disconnect());

/** Something like a screenshot: lines of text, and a window with a picture in it that takes most of the file. */
async function screenshot(page: Page, width: number, height: number): Promise<Buffer> {
  const base64 = await page.evaluate(
    ({ width, height }) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const g = canvas.getContext("2d", { alpha: false })!;
      g.fillStyle = "#101418";
      g.fillRect(0, 0, width, height);
      g.font = "16px monospace";
      for (let y = 20; y < height; y += 20) {
        g.fillStyle = "#d0d7de";
        g.fillText(Array.from({ length: 9 }, () => Math.random().toString(36).slice(2, 10)).join(" "), 10, y);
      }
      const picture = g.createImageData(width / 4, height / 2);
      for (let i = 0; i < picture.data.length; i++) picture.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
      g.putImageData(picture, width / 2, height / 4);
      return canvas.toDataURL("image/png").split(",")[1]!;
    },
    { width, height },
  );
  return Buffer.from(base64, "base64");
}
const sizeOf = (page: Page, file: Buffer) =>
  page.evaluate(async (base64) => {
    const { width, height } = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
    return [width, height];
  }, file.toString("base64"));

const light = (api: APIRequestContext, id: string, headers = {}) => api.get(`/api/assets/${id}?w=1600`, { headers });

test("a finding shows the light copy of a large screenshot and opens the original", async ({ page, playwright, baseURL }) => {
  test.setTimeout(120_000);
  const [admin, owner, consultant] = await Promise.all((["admin", "owner", "consultant"] as const).map((who) => apiAs(playwright, baseURL!, who)));
  const signedOut = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const { items: systems } = (await (await owner!.get("/api/systems", { params: { mine: "1" } })).json()) as { items: { id: string }[] };
  const made = await admin!.post("/api/engagements", { data: { title: `Light copies ${Date.now()}`, type: "web_app", systemIds: [systems[0]!.id] } });
  expect(made.ok(), await made.text()).toBe(true);
  const { id: engagement } = (await made.json()) as { id: string };
  try {
    await page.goto("/");
    const [file, hidden] = [await screenshot(page, 2560, 1440), await screenshot(page, 2560, 1440)];
    expect(file.length).toBeGreaterThan(400_000);
    const [shown, internal] = [await upload(admin!, file, "terminal.png"), await upload(admin!, hidden, "notes.png")];
    const f = await admin!.post(`/api/engagements/${engagement}/findings`, {
      data: { title: "Light copies", systemId: systems[0]!.id, evidence: [{ kind: "image", assetId: shown, caption: "The terminal" }, { kind: "image", assetId: internal, caption: "Our notes", internal: true }] },
    });
    expect(f.ok(), await f.text()).toBe(true);
    const { id: finding } = (await f.json()) as { id: string };
    await prisma.finding.update({ where: { id: finding }, data: { state: "ready", releasedAt: new Date() } });

    // Until there is one, it is the original, and a browser asks again next time.
    const first = await light(admin!, shown);
    expect(first.headers()["cache-control"]).toBe("private, no-cache");
    await expect.poll(async () => (await light(admin!, shown)).headers()["etag"], { timeout: 60_000 }).toBe(`"${shown}-light"`);
    await expect.poll(async () => (await light(admin!, internal)).headers()["etag"], { timeout: 60_000 }).toBe(`"${internal}-light"`);
    const copy = await light(admin!, shown);
    const body = await copy.body();
    expect(body.length).toBeLessThan(file.length * 0.7);
    expect(await sizeOf(page, body)).toEqual([1600, 900]);
    // Without loss, whichever of the two it is.
    const type = copy.headers()["content-type"]!;
    expect(["image/png", "image/webp"]).toContain(type);
    if (type === "image/webp") expect(body.subarray(0, 1024).includes("VP8L")).toBe(true);
    expect(copy.headers()["content-disposition"]).toContain(`terminal-1600.${type.split("/")[1]}`);
    expect((await light(admin!, shown, { "if-none-match": `"${shown}-light"` })).status()).toBe(304);
    // The copy of the original from before doesn't count for it.
    expect((await light(admin!, shown, { "if-none-match": `"${shown}"` })).status()).toBe(200);

    // The original is what everything else gets, byte for byte.
    for (const address of [`/api/assets/${shown}`, `/api/assets/${shown}?w=800`, `/api/assets/${shown}?download=1`]) {
      const answer = await admin!.get(address);
      expect([(await answer.body()).equals(file), answer.headers()["etag"]], address).toEqual([true, `"${shown}"`]);
    }

    // The same people may see it as the original.
    expect((await light(owner!, shown)).headers()["etag"]).toBe(`"${shown}-light"`);
    expect([(await light(owner!, internal)).status(), (await light(consultant!, shown)).status(), (await light(signedOut, shown)).status()]).toEqual([404, 404, 401]);
    expect((await light(consultant!, shown, { "if-none-match": `"${shown}-light"` })).status()).toBe(404);

    await page.goto(`/engagements/${engagement}/findings/${finding}`);
    const picture = page.getByRole("button", { name: "Enlarge The terminal" }).locator("img");
    await expect(picture).toHaveAttribute("src", `/api/assets/${shown}?w=1600`);
    // The page knows how large the original is.
    await expect(picture).toHaveAttribute("width", "2560");
    await picture.scrollIntoViewIfNeeded();
    const width = (img: typeof picture) => expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth));
    await width(picture).toBe(1600);
    await picture.click();
    const large = page.getByRole("dialog").locator("img");
    await expect(large).toHaveAttribute("src", `/api/assets/${shown}`);
    await width(large).toBe(2560);

    // It goes with the original.
    const { path } = await prisma.asset.findUniqueOrThrow({ where: { id: internal } });
    expect(await prisma.lightCopy.count({ where: { path } })).toBe(1);
    const { evidence } = (await (await admin!.get(`/api/findings/${finding}`)).json()) as { evidence: { id: string; assetId: string }[] };
    expect((await admin!.delete(`/api/evidence/${evidence.find((e) => e.assetId === internal)!.id}`)).ok()).toBe(true);
    expect((await light(admin!, internal)).status()).toBe(404);
    expect(await prisma.lightCopy.count({ where: { path } })).toBe(0);
  } finally {
    await prisma.engagement.deleteMany({ where: { id: engagement } });
    await Promise.all([admin!, owner!, consultant!, signedOut].map((a) => a.dispose()));
  }
});

test("a screenshot is drawn again without loss, and a photo as a JPEG", async ({ page }) => {
  const made = await page.evaluate(
    async (code) => {
      const again = (0, eval)(`globalThis.__name = (f) => f; (${code})`) as typeof drawAgain;
      const draw = (paint: (g: OffscreenCanvasRenderingContext2D) => void) => {
        const canvas = new OffscreenCanvas(1200, 800);
        paint(canvas.getContext("2d")!);
        return canvas.transferToImageBitmap();
      };
      const pixels = (picture: ImageBitmap) => {
        const g = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
        g.drawImage(picture, 0, 0);
        return g.getImageData(0, 0, picture.width, picture.height).data;
      };
      const noise = (g: OffscreenCanvasRenderingContext2D, x: number, y: number, width: number, height: number) => {
        const data = g.createImageData(width, height);
        for (let i = 0; i < data.data.length; i++) data.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
        g.putImageData(data, x, y);
      };
      const text = (g: OffscreenCanvasRenderingContext2D) => {
        g.fillStyle = "#fff";
        g.fillRect(0, 0, 1200, 800);
        g.fillStyle = "#123";
        for (let y = 20; y < 800; y += 20) g.fillText("GET /invoices/1042 HTTP/1.1 and a few more words of small text", 10, y);
      };
      const pictures = {
        screen: draw(text),
        // A photo behind the windows doesn't make a screenshot one.
        desktop: draw((g) => (noise(g, 0, 0, 1200, 800), g.fillRect(100, 0, 1000, 800))),
        photo: draw((g) => noise(g, 0, 0, 1200, 800)),
        shadow: draw((g) => (text(g), g.clearRect(0, 0, 60, 800))),
      };
      const out: Record<string, { type: string; small: string; size: number[]; same: boolean }> = {};
      for (const [name, picture] of Object.entries(pictures)) {
        const o = { width: 1200, height: 800 };
        const file = await again(picture, { ...o, pixels: 2_000_000, small: false });
        const [before, after] = [pixels(picture), pixels(await createImageBitmap(file))];
        const { width, height } = await createImageBitmap(await again(picture, { ...o, pixels: 240_000, small: false }));
        out[name] = { type: file.type, small: (await again(picture, { ...o, pixels: 240_000, small: true })).type, size: [width, height], same: before.every((n, i) => n === after[i]) };
      }
      return out;
    },
    String(drawAgain),
  );
  const size = [600, 400];
  expect(made).toEqual({
    screen: { type: "image/png", small: "image/jpeg", size, same: true },
    desktop: { type: "image/png", small: "image/jpeg", size, same: true },
    photo: { type: "image/jpeg", small: "image/jpeg", size, same: false },
    // A JPEG can't be see-through.
    shadow: { type: "image/png", small: "image/png", size, same: true },
  });
});
