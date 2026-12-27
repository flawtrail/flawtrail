import { describe, expect, it } from "vitest";
import { fitPictures, type ReportPicture } from "../src";

// Which pictures of a report are drawn again, and what they lose, when all of them together
// have to fit in a file. What draws them is made up here: the numbers are those of real ones.

const MB = 1024 * 1024;
const QHD = 2560 * 1440;
const UHD = 3840 * 2160;
type Picture = ReportPicture & { lossless: boolean };
const shot = (weight: number, pixels = QHD): Picture => ({ weight, pixels, jpeg: false, lossless: true });
const jpeg = (weight: number, pixels: number): Picture => ({ weight, pixels, jpeg: true, lossless: true });

/** Fits them, and says what was drawn. `photos` are what a painter sees to be photos. */
async function fit(list: Record<string, Picture>, most: number, photos: string[] = []) {
  const pictures = new Map(Object.entries(list));
  const drawn: { ids: string[]; pixels: number; small: boolean }[] = [];
  await fitPictures(pictures, most, async (ids, pixels, small) => {
    drawn.push({ ids, pixels, small });
    return new Map(
      ids.map((id) => {
        const p = pictures.get(id)!;
        const now = Math.min(p.pixels, pixels);
        const lossy = small || p.jpeg || photos.includes(id);
        return [id, { weight: lossy ? now * 0.15 : p.weight * (now / p.pixels) * (now < p.pixels ? 1.2 : 1), pixels: now, jpeg: lossy, lossless: !lossy }];
      }),
    );
  });
  const all = [...pictures.values()];
  return { pictures, drawn, weight: all.reduce((n, p) => n + p.weight, 0), lossless: all.filter((p) => p.lossless).length };
}
const many = (n: number, one: (i: number) => Picture) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, one(i)]));

describe("the pictures of a report", () => {
  it("stay exactly as they are when they fit", async () => {
    const { pictures, drawn } = await fit({ a: shot(2 * MB), b: shot(100_000, 800 * 600), c: jpeg(300_000, 2_000_000) }, 60 * MB);
    expect(drawn).toEqual([]);
    expect(pictures.get("a")).toEqual(shot(2 * MB));
  });

  it("have at most the pixels that paper shows, without loss, when that is lighter", async () => {
    const { pictures, drawn, lossless } = await fit({ large: shot(5 * MB, UHD) }, 60 * MB);
    expect(drawn).toEqual([{ ids: ["large"], pixels: 3_700_000, small: false }]);
    expect([lossless, pictures.get("large")!.pixels]).toEqual([1, 3_700_000]);
    // Plain text on a screen gets larger with fewer pixels, because its edges become soft.
    const list = new Map([["text", shot(600_000, UHD)]]);
    await fitPictures(list, 60 * MB, async () => new Map([["text", shot(800_000)]]));
    expect(list.get("text")).toEqual(shot(600_000, UHD));
  });

  it("become a JPEG when they are photos, and a photo with too many pixels gets fewer", async () => {
    const { pictures, drawn } = await fit({ photo: shot(8 * MB), camera: jpeg(6 * MB, 12_000_000), screen: shot(1.2 * MB) }, 60 * MB, ["photo"]);
    expect(drawn).toEqual([{ ids: ["photo", "camera"], pixels: 3_700_000, small: false }]);
    expect([...pictures.values()].map((p) => p.jpeg)).toEqual([true, true, false]);
  });

  it("are drawn again when they can't go in as they are, also when that is heavier", async () => {
    const list = new Map([["camera", { ...jpeg(1000, 100), anew: true }]]);
    await fitPictures(list, 60 * MB, async (ids) => new Map(ids.map((id) => [id, jpeg(2000, 100)])));
    expect(list.get("camera")).toEqual(jpeg(2000, 100));
  });

  it("are all without loss in a report with 30 of them", async () => {
    const { weight, lossless } = await fit(many(30, (i) => shot(2.1 * MB, i % 2 ? QHD : UHD)), 60 * MB);
    expect(lossless).toBe(30);
    expect(weight).toBeLessThanOrEqual(60 * MB);
  });

  it("lose pixels before they lose sharpness", async () => {
    const { pictures, lossless, weight } = await fit(many(40, () => shot(2 * MB)), 60 * MB);
    expect(lossless).toBe(40);
    expect(Math.min(...[...pictures.values()].map((p) => p.pixels))).toBe(1920 * 1080);
    expect(weight).toBeLessThanOrEqual(60 * MB);
  });

  it("become JPEGs one by one, the largest first, and no more of them than it takes", async () => {
    const { pictures, drawn, weight } = await fit(many(100, (i) => shot((1 + i / 50) * MB)), 60 * MB);
    const lossy = [...pictures.values()].map((p) => p.jpeg);
    const first = lossy.indexOf(true);
    expect(first).toBeGreaterThan(20);
    expect(lossy.slice(first).every(Boolean)).toBe(true);
    expect(weight).toBeLessThanOrEqual(60 * MB);
    expect(weight).toBeGreaterThan(45 * MB);
    // Nobody waits for pictures that are drawn without loss first and then again.
    expect(drawn[0]!.small).toBe(true);
  });

  it("have fewer pixels as the last way out, but never so few that nobody could read them", async () => {
    const some = await fit(many(300, () => shot(2.5 * MB)), 60 * MB);
    expect(some.weight).toBeLessThanOrEqual(60 * MB);
    expect(some.lossless).toBe(0);
    const [{ pixels }] = [...some.pictures.values()] as [Picture];
    expect(pixels).toBeGreaterThan(700_000);
    expect(pixels).toBeLessThan(1920 * 1080);
    // A few show how large they get, so that hundreds aren't drawn twice.
    expect(some.drawn.reduce((n, d) => n + d.ids.length, 0)).toBeLessThanOrEqual(312);

    const far = await fit(many(2000, () => shot(2.5 * MB)), 60 * MB);
    expect(Math.min(...[...far.pictures.values()].map((p) => p.pixels))).toBe(700_000);
  });

  it("are left alone when nothing makes them smaller", async () => {
    const { drawn } = await fit({ drawing: { ...shot(5 * MB, 0), fixed: true } }, MB);
    expect(drawn).toEqual([]);
    // It tries each only once.
    let times = 0;
    await fitPictures(new Map([["a", shot(MB)]]), 1000, async (ids) => (times++, new Map(ids.map((id) => [id, shot(MB)]))));
    expect(times).toBeLessThan(8);
  });
});
