import { describe, expect, it } from "vitest";
import { averageBlocks, blocksFor, smoothBlocks, type Pixels } from "../../../packages/ui/src/picture/blur";
import { isMoving } from "../../../packages/ui/src/picture/moving";

/** A picture from a function that says how dark each pixel is. */
function pixels(width: number, height: number, at: (x: number, y: number) => [number, number, number, number?]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) data.set([...at(x, y), 255].slice(0, 4) as number[], i);
  return { data, width, height } as Pixels;
}
const blurred = (p: Pixels) => smoothBlocks(averageBlocks(p, blocksFor(p.width, p.height)), p.width, p.height);

/** Letters of 8 × 16 pixels made of random dots: `ink` of the 128 are black. */
function writing(width: number, height: number, seed: number, ink: number): Pixels {
  let s = seed;
  const random = () => (s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const dark = new Set<number>();
  for (let cy = 0; cy < height; cy += 16)
    for (let cx = 0; cx < width; cx += 8) {
      const dots = Array.from({ length: 128 }, (_, i) => i).sort(() => random() - 0.5);
      for (const d of dots.slice(0, ink)) dark.add((cy + (d >> 3)) * width + cx + (d & 7));
    }
  return pixels(width, height, (x, y) => (dark.has(y * width + x) ? [0, 0, 0] : [255, 255, 255]));
}

describe("the blur of a picture", () => {
  it("knows only a few blocks, however large the area", () => {
    expect(blocksFor(90, 20)).toEqual({ columns: 1, rows: 1 });
    expect(blocksFor(300, 24)).toEqual({ columns: 3, rows: 1 });
    expect(blocksFor(3000, 2000)).toEqual({ columns: 4, rows: 2 });
    for (const [w, h] of [[1, 1], [97, 96], [5000, 10], [10, 5000], [383, 385]] as const) {
      const { columns, rows } = blocksFor(w, h);
      expect(Math.max(columns, rows)).toBeLessThanOrEqual(4);
      expect(Math.min(columns, rows)).toBeGreaterThanOrEqual(1);
    }
  });

  it("averages each block and rounds it", () => {
    const half = pixels(200, 10, (x) => (x < 100 ? [0, 0, 0] : [255, 128, 0]));
    expect(averageBlocks(half, { columns: 2, rows: 1 }).colors).toEqual([0, 0, 0, 255, 136, 0]);
    // What shines through a transparent picture is white paper.
    expect(averageBlocks(pixels(10, 10, () => [0, 0, 0, 0]), { columns: 1, rows: 1 }).colors).toEqual([255, 255, 255]);
  });

  it("is the same picture for two texts of the same weight", () => {
    const first = writing(384, 32, 1, 32);
    const second = writing(384, 32, 99, 32);
    expect(first.data).not.toEqual(second.data);
    expect(blurred(first)).toEqual(blurred(second));
  });

  it("is seldom another picture for a letter more or less", () => {
    const shows = Array.from({ length: 60 }, (_, i) => {
      const one = writing(384, 32, i, 5 + i);
      const other = { ...one, data: one.data.slice() };
      // One letter painted over with white.
      for (let y = 0; y < 16; y++) other.data.fill(255, (y * 384 + 40) * 4, (y * 384 + 48) * 4);
      return averageBlocks(one, blocksFor(384, 32)).colors.join() !== averageBlocks(other, blocksFor(384, 32)).colors.join();
    }).filter(Boolean).length;
    expect(shows).toBeLessThan(60 / 4);
  });

  it("does keep the rough colour, which is why passwords are blacked out", () => {
    expect(blurred(writing(384, 32, 1, 10))).not.toEqual(blurred(writing(384, 32, 1, 60)));
  });

  it("is smooth, solid, and never leaves the range of its blocks", () => {
    const out = smoothBlocks({ columns: 2, rows: 1, colors: [0, 0, 0, 255, 255, 255] }, 200, 4);
    const row = Array.from({ length: 200 }, (_, x) => out[x * 4]!);
    expect(row[0]).toBe(0);
    expect(row.at(-1)).toBe(255);
    expect(row.every((v, i) => !i || (v >= row[i - 1]! && v - row[i - 1]! < 8))).toBe(true);
    expect(out.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
  });
});

describe("a picture that moves", () => {
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0];
  const gif = (...frames: number[][]) => new Uint8Array([...Buffer.from("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x21, 0xf9, 4, 0, 10, 0, 0, 0, ...frames.flat(), 0x3b]);
  const png = (...chunks: string[]) => new Uint8Array(Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), ...chunks.map((c) => Buffer.concat([Buffer.from([0, 0, 0, 2]), Buffer.from(c), Buffer.alloc(6)]))]));

  it("is told apart from one that doesn't", () => {
    expect(isMoving(gif(frame))).toBe(false);
    expect(isMoving(gif(frame, frame))).toBe(true);
    expect(isMoving(png("IHDR", "IDAT"))).toBe(false);
    expect(isMoving(png("IHDR", "acTL", "IDAT"))).toBe(true);
    expect(isMoving(new Uint8Array([...Buffer.from("RIFF____WEBPVP8X"), 10, 0, 0, 0, 2]))).toBe(true);
    expect(isMoving(new Uint8Array([...Buffer.from("RIFF____WEBPVP8X"), 10, 0, 0, 0, 0]))).toBe(false);
  });

  it("copes with broken and empty files", () => {
    for (const b of [[], [0x47], [...Buffer.from("GIF89a")], [...gif(frame).slice(0, 30)], [...png("IHDR").slice(0, 14)]]) expect(isMoving(new Uint8Array(b))).toBe(false);
  });
});
