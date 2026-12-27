// The pictures of a report in its PDF or Word file. A screenshot goes in as it is, or is drawn
// again without loss. A photo goes in as a JPEG, and so do the largest screenshots when all of
// them together would make a file that can't be kept. The print page and the worker share this:
// they differ in what a picture takes in their file.

/** Every pixel of a 1440p screen: about 380 dots per inch on a page. A larger one gets so many. */
const PRINT = 3_700_000;
/** 1920 × 1080, or about 280 dots per inch, which is still sharp on paper. */
const SHARP = 2_073_600;
/** Less than this is hard to read. */
const FEWEST = 700_000;
/** More would fill the memory of whoever opens the file. */
const MOST = 16_000_000;

/** What to expect before anything is drawn: bytes for each pixel of a JPEG, and what smooth edges add to a screenshot with fewer pixels. */
const JPEG_BYTES = 0.18;
const SMOOTHED = 1.25;
/** So many show how large the others are going to be. */
const SAMPLE = 12;

export interface ReportPicture {
  /** What it takes in the file, in bytes. */
  weight: number;
  pixels: number;
  jpeg: boolean;
  /** It can't go in the way it is. */
  anew?: boolean;
  /** Nothing here makes it smaller. */
  fixed?: boolean;
}

/** Draws these again with at most so many pixels, by `drawAgain`. What it can't draw isn't in the answer. */
export type DrawPictures<P extends ReportPicture> = (ids: string[], pixels: number, small: boolean) => Promise<Map<string, P>>;

/** Makes them fit together in so many bytes, and loses as little as that takes. Changes the map. */
export async function fitPictures<P extends ReportPicture>(pictures: Map<string, P>, most: number, draw: DrawPictures<P>): Promise<void> {
  const sum = (list: Iterable<P>, of: (p: P) => number) => [...list].reduce((n, p) => n + of(p), 0);
  const all = () => sum(pictures.values(), (p) => p.weight);
  const which = (is: (p: P) => boolean) => [...pictures].flatMap(([id, p]) => (!p.fixed && is(p) ? [id] : []));
  const again = async (ids: string[], pixels: number, small: boolean) => {
    if (!ids.length) return;
    for (const [id, made] of await draw(ids, pixels, small)) {
      const now = pictures.get(id)!;
      if (now.anew || made.weight < now.weight) pictures.set(id, made);
    }
  };
  /** The largest screenshots, until all of them would fit. `now` and `then`: what each takes before and after. */
  const largest = (now: (p: P) => number, then: (p: P) => number, not = new Set<string>()) => {
    let over = sum(pictures.values(), now) - most;
    const ids: string[] = [];
    const list = [...pictures].filter(([id, p]) => !p.jpeg && !p.fixed && !not.has(id) && then(p) < now(p));
    for (const [id, p] of list.toSorted(([, a], [, b]) => now(b) - now(a))) {
      if (over <= 0) break;
      over -= now(p) - then(p);
      ids.push(id);
    }
    return { ids, over };
  };
  const sharp = (p: P) => (p.jpeg || p.fixed ? p.weight : Math.min(p.weight, (p.weight * SMOOTHED * SHARP) / p.pixels));
  const jpeg = (p: P) => Math.min(p.pixels, SHARP) * JPEG_BYTES;
  /** One step, for the largest first, until they fit or it was tried with all of them. */
  const untilTheyFit = async (then: (p: P) => number, small: boolean) => {
    const tried = new Set<string>();
    while (all() > most) {
      const { ids } = largest((p) => p.weight, then, tried);
      if (!ids.length) return;
      ids.forEach((id) => tried.add(id));
      await again(ids, SHARP, small);
    }
  };

  // Photos: with a byte or more for each pixel it can be one, and who draws it looks. And what can't stay as it is.
  await again(which((p) => p.anew || p.pixels > MOST || (p.jpeg ? p.pixels > PRINT : p.weight >= p.pixels)), PRINT, false);
  // What only fits as a JPEG becomes one right away. Drawing hundreds of them without loss first would take minutes.
  const { ids, over } = largest(sharp, jpeg);
  let pixels = SHARP;
  if (over > 0) {
    // And that isn't enough: with fewer pixels too. How many is seen from some of them, or all would be drawn twice.
    const some = ids.filter((_, i) => i % Math.ceil(ids.length / SAMPLE) === 0);
    const these = (list: string[]) => list.map((id) => pictures.get(id)!);
    const room = (most - all() + sum(these(ids), (p) => p.weight)) * 0.95;
    const share = (bytes: number) => Math.min(pixels, Math.max(FEWEST, Math.floor(room / (ids.length * bytes))));
    pixels = share(JPEG_BYTES);
    await again(some, pixels, true);
    pixels = share(sum(these(some), (p) => p.weight) / sum(these(some), (p) => p.pixels));
  }
  await again(ids.filter((id) => !pictures.get(id)!.jpeg || pictures.get(id)!.pixels > pixels), pixels, true);
  await again(which((p) => !p.jpeg && p.pixels > PRINT), PRINT, false);
  await untilTheyFit(sharp, false);
  await untilTheyFit(jpeg, true);
  while (pixels > FEWEST) {
    const now = all();
    if (now <= most) break;
    pixels = Math.max(FEWEST, Math.floor(pixels * (most / now) * 0.95));
    await again(which((p) => p.pixels > pixels), pixels, true);
  }
}

/**
 * Draws a picture with at most so many pixels: without loss, unless it is a photo or has to be
 * `small`. A JPEG can't be see-through, like the shadow around a window on a Mac. A `drawing`
 * has no pixels of its own and is always as large as asked.
 *
 * Runs in a browser. The worker sends it there as text, so it uses nothing from outside of it.
 */
export async function drawAgain(picture: ImageBitmap | HTMLImageElement, o: { width: number; height: number; pixels: number; small: boolean; drawing?: boolean }): Promise<Blob> {
  const fits = Math.sqrt(o.pixels / (o.width * o.height));
  const scale = o.drawing ? fits : Math.min(1, fits);
  const paper = (width: number, height: number, alpha: boolean) => {
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
    const g = canvas.getContext("2d", { alpha })!;
    g.imageSmoothingQuality = "high";
    return { canvas, g };
  };
  const probe = paper(64, 64, true);
  probe.g.drawImage(picture, 0, 0, 64, 64);
  const solid = probe.g.getImageData(0, 0, 64, 64).data.every((n, i) => i % 4 !== 3 || n === 255);

  let photo = false;
  if (solid && !o.small && !o.drawing) {
    // In a photo hardly any pixel is the same as the one beside it. A screenshot has flat colours, also with a photo behind its windows.
    const [width, lines] = [Math.min(o.width, 4096), 32];
    const { g } = paper(width, lines, false);
    for (let i = 0; i < lines; i++) g.drawImage(picture, Math.floor((o.width - width) / 2), Math.floor(((i + 0.5) / lines) * o.height), width, 1, 0, i, width, 1);
    const pixels = new Uint32Array(g.getImageData(0, 0, width, lines).data.buffer);
    let same = 0;
    for (let i = 1; i < pixels.length; i++) if (pixels[i] === pixels[i - 1]) same++;
    photo = same < pixels.length / 5;
  }

  const { canvas, g } = paper(o.width * scale, o.height * scale, !solid);
  g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  if (solid && o.small) return canvas.convertToBlob({ type: "image/jpeg", quality: 0.86 });
  return canvas.convertToBlob(photo ? { type: "image/jpeg", quality: 0.92 } : { type: "image/png" });
}
