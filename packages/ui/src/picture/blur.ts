// What a "blur" is here. A real one spreads the text out, and what is spread
// out can be put back together, or matched against every likely password. So the
// area becomes a few blocks, each the average of everything in it, and those are
// smoothed into each other. The smoothing starts from the averages alone, so
// nothing comes back.
//
// What is left of the original is the rough colour of at most a few blocks: a
// long text in thin letters is still a little lighter than one in bold.

export interface Pixels extends Pick<ImageData, "data" | "width" | "height"> {}

export interface Blocks {
  columns: number;
  rows: number;
  /** Red, green and blue of every block, row by row. */
  colors: number[];
}

/** No more blocks than this along the longer side … */
const MOST = 4;
/** … and none smaller, unless the whole area is: a block is always wider than a few letters. */
const SMALLEST = 96;
/** Averages are rounded to one of 16 steps, so that a letter more or less seldom shows. */
const STEP = 17;

export function blocksFor(width: number, height: number): { columns: number; rows: number } {
  const side = Math.max(width / MOST, height / MOST, SMALLEST);
  return { columns: Math.max(1, Math.floor(width / side)), rows: Math.max(1, Math.floor(height / side)) };
}

/** The average of every block. Transparent pixels count as white. */
export function averageBlocks(p: Pixels, { columns, rows }: { columns: number; rows: number }): Blocks {
  const sums = new Float64Array(columns * rows * 3);
  const counts = new Float64Array(columns * rows);
  for (let y = 0, i = 0; y < p.height; y++) {
    const row = Math.floor((y * rows) / p.height) * columns;
    for (let x = 0; x < p.width; x++, i += 4) {
      const block = row + Math.floor((x * columns) / p.width);
      const alpha = p.data[i + 3]! / 255;
      for (let c = 0; c < 3; c++) sums[block * 3 + c]! += 255 + (p.data[i + c]! - 255) * alpha;
      counts[block]!++;
    }
  }
  return { columns, rows, colors: Array.from(sums, (sum, i) => Math.round(sum / Math.max(1, counts[Math.floor(i / 3)]!) / STEP) * STEP) };
}

/** The blocks as a picture of any size, each running into the next. Every pixel is solid. */
export function smoothBlocks(b: Blocks, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  const across = between(width, b.columns);
  const down = between(height, b.rows);
  for (let y = 0, i = 0; y < height; y++) {
    const v = down[y]!;
    const line = Array.from({ length: b.columns * 3 }, (_, k) => mix(b.colors[v.a * b.columns * 3 + k]!, b.colors[v.b * b.columns * 3 + k]!, v.part));
    for (let x = 0; x < width; x++, i += 4) {
      const h = across[x]!;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(mix(line[h.a * 3 + c]!, line[h.b * 3 + c]!, h.part));
      out[i + 3] = 255;
    }
  }
  return out;
}

const mix = (a: number, b: number, part: number) => a + (b - a) * part;

/** For every pixel along a side: the two blocks whose middles it lies between, and how far along. */
function between(length: number, blocks: number): { a: number; b: number; part: number }[] {
  return Array.from({ length }, (_, i) => {
    const at = Math.min(Math.max(((i + 0.5) * blocks) / length - 0.5, 0), blocks - 1);
    const a = Math.floor(at);
    return { a, b: Math.min(a + 1, blocks - 1), part: at - a };
  });
}
