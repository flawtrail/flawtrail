// The pictures of a report as they go into its PDF. Chrome keeps every picture in full,
// so thirty screenshots of large screens made a file too large to keep. Here they are
// drawn again at the size paper needs. The originals stay as they are in the finding.

/** So many pixels stay sharp on paper as wide as the page (about 350 dots per inch for a wide screen). */
const PIXELS = 3_600_000;
/** Less than this is hard to read. */
const FEWEST_PIXELS = 700_000;
/** All of them together: a PDF of up to 80 MB can be kept (ASSET_LIMITS in packages/db). */
export const PICTURES_BYTES = 60 * 1024 * 1024;
/** A small picture stays exactly as it is while there is room for all of them. */
const SMALL = { pixels: 1_000_000, bytes: 500_000 };
const AT_ONCE = 4;

/** Draws a picture with at most so many pixels, small ones only when `all` is set. Null when it stays as it is. */
export type Draw = (file: Blob, pixels: number, all: boolean) => Promise<Blob | null>;

/** What a picture takes in the PDF. Chrome writes a JPEG as it is, and the pixels of any other kind, which take more than a PNG. */
const weight = (file: Blob) => file.size * (file.type === "image/jpeg" ? 1 : 2);

/** The uploads in a report, whatever part of it they are in. */
export function picturesIn(...parts: unknown[]): string[] {
  const found = new Set<string>();
  const look = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    for (const [key, value] of Object.entries(x)) {
      if (key === "assetId" && typeof value === "string") found.add(value);
      else look(value);
    }
  };
  parts.forEach(look);
  return [...found];
}

/** Drawn on a canvas as a JPEG, or as a PNG when it can be seen through, like the shadow around a window on a Mac. */
const draw: Draw = async (file, pixels, all) => {
  // A drawing is sharp at any size, and a GIF is small.
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return null;
  const picture = await createImageBitmap(file);
  try {
    const { width, height } = picture;
    if (!all && width * height <= SMALL.pixels && file.size <= SMALL.bytes) return null;
    const scale = Math.min(1, Math.sqrt(pixels / (width * height)));
    const [whole, probe] = [[width * scale, height * scale] as const, [64, 64] as const].map(([w, h]) => {
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
      const g = canvas.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return { canvas, g };
    });
    const solid = probe!.g.getImageData(0, 0, 64, 64).data.every((n, i) => i % 4 !== 3 || n === 255);
    return await whole!.canvas.convertToBlob(solid ? { type: "image/jpeg", quality: 0.86 } : { type: "image/png" });
  } finally {
    picture.close();
  }
};

const written = (file: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(file);
  });

/**
 * The large pictures among these uploads, written out in place and made smaller. What isn't
 * in the answer is shown from its own address, also when it can't be read here.
 */
export async function smallerPictures(ids: string[], address: (id: string) => string, by: Draw = draw, most = PICTURES_BYTES): Promise<Map<string, string>> {
  const files = new Map<string, Blob>();
  const drawn = new Set<string>();
  const each = async (work: (id: string) => Promise<void>) => {
    const left = [...ids];
    const next = async () => {
      for (let id = left.shift(); id; id = left.shift()) await work(id).catch(() => undefined);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
  };
  const drawAgain = async (id: string, pixels: number, all: boolean) => {
    const file = files.get(id);
    const made = file && (await by(file, pixels, all));
    if (!made || weight(made) >= weight(file)) return;
    files.set(id, made);
    drawn.add(id);
  };
  // One after the other for each of them, so that the large ones are never all in memory.
  await each(async (id) => {
    const r = await fetch(address(id));
    if (!r.ok) return;
    files.set(id, await r.blob());
    await drawAgain(id, PIXELS, false);
  });
  // Many of them share the room there is.
  for (let pixels = PIXELS; pixels > FEWEST_PIXELS; ) {
    const all = [...files.values()].reduce((n, f) => n + weight(f), 0);
    if (all <= most) break;
    pixels = Math.max(FEWEST_PIXELS, Math.floor(pixels * (most / all) * 0.95));
    await each((id) => drawAgain(id, pixels, true));
  }
  return new Map(await Promise.all([...drawn].map(async (id) => [id, await written(files.get(id)!)] as const)));
}
