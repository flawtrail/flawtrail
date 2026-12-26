import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect } from "./fixtures";

// Making pictures, drawing on them in the editor, and reading the pixels of
// what was stored. All of it in the browser under test: there is no other
// picture library here.

export interface Painted {
  /** Text, black on white. */
  lines?: { text: string; x: number; y: number }[];
  type?: "image/png" | "image/jpeg" | "image/webp";
}
/**
 * A white picture with a coloured edge on its right half, so that a turned or cut
 * one shows, and a dot of its own: the same file twice would be the same upload,
 * also for another test that runs at the same time.
 */
export async function paint(page: Page, width: number, height: number, o: Painted = {}): Promise<Buffer> {
  const base64 = await page.evaluate(
    ({ width, height, o }) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, width, height);
      g.fillStyle = "#0a7a4b";
      g.fillRect(width / 2, 0, width / 2, 12);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = `hsl(${Math.random() * 360} 80% 50%)`;
        g.fillRect((i % 2) * 8, height - 16 + (i >> 1) * 8, 8, 8);
      }
      g.fillStyle = "#000";
      g.font = "bold 24px monospace";
      for (const l of o.lines ?? []) g.fillText(l.text, l.x, l.y);
      return canvas.toDataURL(o.type ?? "image/png", 0.95).split(",")[1]!;
    },
    { width, height, o },
  );
  return Buffer.from(base64, "base64");
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Seen {
  width: number;
  height: number;
  /** For each area: its colours, most frequent first, and a word for exactly these pixels. */
  areas: { colors: string[]; pixels: string }[];
}
/** The pixels of a picture file. */
export async function look(page: Page, file: Buffer, areas: Area[]): Promise<Seen> {
  return page.evaluate(
    async ({ base64, areas }) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]), { imageOrientation: "none" });
      const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
      const g = canvas.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(bitmap, 0, 0);
      return {
        width: bitmap.width,
        height: bitmap.height,
        areas: areas.map((a) => {
          const { data } = g.getImageData(a.x, a.y, a.width, a.height);
          const count = new Map<string, number>();
          let sum = 7;
          for (let i = 0; i < data.length; i += 4) {
            const color = [...data.subarray(i, i + 4)].join();
            count.set(color, (count.get(color) ?? 0) + 1);
            for (let c = 0; c < 4; c++) sum = (Math.imul(sum, 31) + data[i + c]!) | 0;
          }
          return { colors: [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c), pixels: String(sum) };
        }),
      };
    },
    { base64: file.toString("base64"), areas },
  );
}
export const BLACK = "0,0,0,255";

export async function upload(api: APIRequestContext, file: Buffer, name = "screen.png", mimeType = "image/png"): Promise<string> {
  const r = await api.post("/api/assets", { multipart: { kind: "evidence", file: { name, mimeType, buffer: file } } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { id: string }).id;
}
export async function stored(api: APIRequestContext, assetId: string): Promise<Buffer> {
  const r = await api.get(`/api/assets/${assetId}`);
  expect(r.status()).toBe(200);
  return r.body();
}

/** The editor when it is open, with where things in the picture are on the screen. */
export async function editor(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Black out or mark up" });
  const stage = dialog.getByRole("application", { name: "Picture" });
  const img = stage.locator("img");
  await expect(img).toBeVisible();
  // It has slid into place.
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
  const point = async (x: number, y: number) => {
    const [box, width] = [(await img.boundingBox())!, await img.evaluate((el: HTMLImageElement) => el.naturalWidth)];
    return { x: box.x + (x * box.width) / width, y: box.y + (y * box.width) / width };
  };
  return {
    dialog,
    stage,
    point,
    mark: (n: number): Locator => dialog.getByRole("button", { name: new RegExp(`^Mark ${n}:`) }),
    marks: dialog.getByRole("button", { name: /^Mark \d+:/ }),
    async drag(x1: number, y1: number, x2: number, y2: number) {
      const [a, b] = [await point(x1, y1), await point(x2, y2)];
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2);
      await page.mouse.move(b.x, b.y);
      await page.mouse.up();
    },
  };
}
