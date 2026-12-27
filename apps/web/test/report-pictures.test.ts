import { describe, expect, it, vi } from "vitest";
import { emptyPicture } from "../app/composables/useNearPictures";
import { picturesIn, printPictures, type Painter, type PrintPicture } from "../app/utils/print-pictures";

// What goes into the PDF of a report, and an empty picture on the screen. Which pictures lose
// something when they don't fit is tested in core (report-pictures.test.ts).

const address = (id: string) => `/api/assets/${id}`;
/** Every upload is a picture of 1000 bytes, and "gone" isn't there. */
const asked: string[] = [];
vi.stubGlobal("fetch", async (url: string) => (asked.push(url), url.endsWith("gone") ? new Response(null, { status: 404 }) : new Response(new Uint8Array(1000), { headers: { "content-type": "image/png" } })));
class Reader {
  result = "";
  onload = () => {};
  readAsDataURL(file: Blob) {
    this.result = `data:${file.type};${file.size}`;
    queueMicrotask(() => this.onload());
  }
}
vi.stubGlobal("FileReader", Reader);

describe("the pictures of a PDF", () => {
  it("are found wherever the report has them, once each", () => {
    const content = { type: "doc", content: [{ type: "figure", attrs: { assetId: "a" } }] };
    const data = { findings: [{ evidence: [{ kind: "image", assetId: "b" }, { kind: "http", assetId: null }], steps: { type: "doc", content: [{ type: "image", attrs: { assetId: "a" } }] } }] };
    expect(picturesIn(content, data, null)).toEqual(["a", "b"]);
  });

  /** A screenshot of 1440p, and a JPEG or a PNG with fewer pixels in its place. */
  const paint = (weight: number, drawn = weight / 5): Painter & { drawn: number[] } => {
    const asked: number[] = [];
    return {
      drawn: asked,
      look: async () => ({ weight, pixels: 3_686_400, jpeg: false }),
      draw: async (_file, pixels, small): Promise<PrintPicture> => (asked.push(pixels), { weight: drawn, pixels, jpeg: small, file: new Blob([new Uint8Array(drawn)], { type: small ? "image/jpeg" : "image/png" }) }),
    };
  };

  it("stay what they are, at their own address, when all of them fit", async () => {
    const by = paint(1000);
    expect(await printPictures(["a", "b"], address, by, 2000)).toEqual(new Map());
    expect(by.drawn).toEqual([]);
  });

  it("are written out in place when they were drawn again, and read again only for that", async () => {
    asked.length = 0;
    expect(await printPictures(["a", "b"], address, paint(1000), 1800)).toEqual(new Map([["a", "data:image/png;200"]]));
    expect(asked).toEqual(["/api/assets/a", "/api/assets/b", "/api/assets/a"]);
  });

  it("come from their own address when they are missing or can't be drawn", async () => {
    const by = paint(1000);
    expect((await printPictures(["a", "gone"], address, by, 5000)).size).toBe(0);
    expect((await printPictures(["a"], address, { ...by, look: async () => Promise.reject(new Error("not a picture")) }, 10)).size).toBe(0);
    expect((await printPictures(["a"], address, { ...by, draw: async () => null }, 10)).size).toBe(0);
  });
});

describe("an empty picture on the screen", () => {
  it("is as large as the real one, is another one for each, and holds nothing else", () => {
    const svg = decodeURIComponent(emptyPicture("abc", [3840, 2160]));
    expect(svg).toBe('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" id="abc" width="3840" height="2160"/>');
    expect(emptyPicture("abd", [3840, 2160])).not.toBe(emptyPicture("abc", [3840, 2160]));
    expect(decodeURIComponent(emptyPicture('"><script>', [1, 1]))).toContain('id="script"');
  });
});
