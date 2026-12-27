import { describe, expect, it, vi } from "vitest";
import { emptyPicture } from "../app/composables/useNearPictures";
import { picturesIn, smallerPictures, type Draw } from "../app/utils/print-pictures";

// What keeps a report with hundreds of screenshots small enough to open, print and send.

const address = (id: string) => `/api/assets/${id}`;
/** Every upload is a picture of 1000 bytes, and "gone" isn't there. */
const serve = () => vi.stubGlobal("fetch", async (url: string) => (url.endsWith("gone") ? new Response(null, { status: 404 }) : new Response(new Uint8Array(1000), { headers: { "content-type": "image/png" } })));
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

  it("get smaller until all of them fit together", async () => {
    serve();
    const asked: number[] = [];
    // As a real one: half the pixels, half the file.
    const draw: Draw = async (_file, pixels) => (asked.push(pixels), new Blob([new Uint8Array(Math.round(pixels / 10_000))], { type: "image/jpeg" }));
    const few = await smallerPictures(["a", "b"], address, draw, 1000);
    expect(few).toEqual(new Map([["a", "data:image/jpeg;360"], ["b", "data:image/jpeg;360"]]));
    expect(new Set(asked).size).toBe(1);

    asked.length = 0;
    const many = await smallerPictures(Array.from({ length: 6 }, (_, i) => `p${i}`), address, draw, 1000);
    const all = [...many.values()].reduce((n, v) => n + Number(v.split(";")[1]), 0);
    expect(all).toBeLessThanOrEqual(1000);
    expect(new Set(asked).size).toBe(2);
  });

  it("count a PNG for what it takes in the PDF, and small ones too when there is no room", async () => {
    serve();
    // Six PNGs of 1000 bytes take 12,000: all are drawn, though each is small.
    const seen: boolean[] = [];
    const draw: Draw = async (_file, _pixels, all) => (seen.push(all), all ? new Blob([new Uint8Array(500)], { type: "image/jpeg" }) : null);
    const ids = Array.from({ length: 6 }, (_, i) => `p${i}`);
    expect((await smallerPictures(ids, address, draw, 11_999)).size).toBe(6);
    expect(seen.filter((all) => all)).toHaveLength(6);
    expect((await smallerPictures(ids, address, draw, 12_000)).size).toBe(0);
    // One that would only get larger stays as it is.
    expect((await smallerPictures(ids, address, async () => new Blob([new Uint8Array(1000)], { type: "image/png" }), 100)).size).toBe(0);
  });

  it("stop getting smaller where nobody could read them", async () => {
    serve();
    const asked: number[] = [];
    const draw: Draw = async (_file, pixels) => (asked.push(pixels), new Blob([new Uint8Array(900)], { type: "image/jpeg" }));
    await smallerPictures(["a", "b"], address, draw, 100);
    expect(Math.min(...asked)).toBe(700_000);
    expect(asked.length).toBe(4);
  });

  it("come from their own address when they stay as they are, are missing or can't be drawn", async () => {
    serve();
    const draw: Draw = async (_file) => null;
    expect((await smallerPictures(["a", "gone"], address, draw)).size).toBe(0);
    expect((await smallerPictures(["a"], address, async () => Promise.reject(new Error("not a picture")))).size).toBe(0);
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
