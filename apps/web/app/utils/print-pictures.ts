import { drawAgain, fitPictures, type ReportPicture } from "@flawtrail/core";

// The pictures of a report as they go into its PDF. A screenshot stays as sharp as it is, or
// is drawn again without loss at the size paper needs. Which ones, and what happens when all of
// them wouldn't fit, is in core (report-pictures.ts). The originals stay as they are in the finding.

/** All of them together: a PDF of up to 80 MB can be kept (ASSET_LIMITS in packages/db). */
export const PICTURES_BYTES = 60 * 1024 * 1024;
const AT_ONCE = 4;

/** `file`: drawn again. Without one it is shown from its own address. */
export type PrintPicture = ReportPicture & { file?: Blob };

export interface Painter {
  /** What it takes in the PDF as it is. Null when it isn't a picture. */
  look: (file: Blob) => Promise<PrintPicture | null>;
  draw: (file: Blob, pixels: number, small: boolean) => Promise<PrintPicture | null>;
}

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

/**
 * Chrome writes a JPEG into a PDF as it is, and of any other picture the colours of every pixel,
 * compressed. That is less than a PNG for plain screens and more for photos, so this compresses
 * a part of them the same way.
 */
async function weigh(picture: ImageBitmap): Promise<number> {
  const { width, height } = picture;
  const lines = Math.min(16, height);
  const bands = Math.min(12, Math.ceil(height / lines));
  const canvas = new OffscreenCanvas(width, lines * bands);
  const g = canvas.getContext("2d", { alpha: false })!;
  for (let i = 0; i < bands; i++) g.drawImage(picture, 0, Math.floor(((height - lines) * (i + 0.5)) / bands), width, lines, 0, i * lines, width, lines);
  const { data } = g.getImageData(0, 0, width, canvas.height);
  const colours = new Uint8Array((data.length / 4) * 3);
  for (let from = 0, to = 0; from < data.length; from += 4) {
    colours[to++] = data[from]!;
    colours[to++] = data[from + 1]!;
    colours[to++] = data[from + 2]!;
  }
  const packed = await new Response(new Blob([colours]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
  return Math.round((packed.byteLength * height) / canvas.height);
}

async function open<T>(file: Blob, work: (picture: ImageBitmap) => Promise<T>): Promise<T> {
  const picture = await createImageBitmap(file);
  try {
    return await work(picture);
  } finally {
    picture.close();
  }
}

const painter: Painter = {
  async look(file) {
    // A drawing is sharp at any size, and a GIF is small.
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return { weight: file.size * 2, pixels: 0, jpeg: false, fixed: true };
    const jpeg = file.type === "image/jpeg";
    // A camera writes where it was. As it is, that would go into the PDF too.
    const camera = jpeg && new TextDecoder("latin1").decode(await file.slice(0, 65_536).arrayBuffer()).includes("Exif\0");
    return open(file, async (p) => ({ weight: jpeg ? file.size : await weigh(p), pixels: p.width * p.height, jpeg, anew: camera }));
  },
  draw: (file, pixels, small) =>
    open(file, async (p) => {
      const made = await drawAgain(p, { width: p.width, height: p.height, pixels, small });
      return open(made, async (now) => ({ weight: made.type === "image/jpeg" ? made.size : await weigh(now), pixels: now.width * now.height, jpeg: made.type === "image/jpeg", file: made }));
    }),
};

const written = (file: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(file);
  });

/**
 * The pictures among these uploads that go into the PDF in another way than they are, written
 * out in place. What isn't in the answer is shown from its own address, also when it can't be
 * read here.
 */
export async function printPictures(ids: string[], address: (id: string) => string, by: Painter = painter, most = PICTURES_BYTES): Promise<Map<string, string>> {
  // Each is read again whenever it is needed, so that the large ones are never all in memory.
  const each = async (which: string[], work: (file: Blob) => Promise<PrintPicture | null>) => {
    const found = new Map<string, PrintPicture>();
    const left = [...which];
    const next = async () => {
      for (let id = left.shift(); id; id = left.shift()) {
        const r = await fetch(address(id)).catch(() => null);
        const picture = r?.ok ? await r.blob().then(work).catch(() => null) : null;
        if (picture) found.set(id, picture);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    return found;
  };
  const seen = await each(ids, by.look);
  const pictures = new Map(ids.flatMap((id) => (seen.has(id) ? [[id, seen.get(id)!] as const] : [])));
  await fitPictures(pictures, most, (which, pixels, small) => each(which, (file) => by.draw(file, pixels, small)));
  return new Map(await Promise.all([...pictures].flatMap(([id, p]) => (p.file ? [written(p.file).then((url) => [id, url] as const)] : []))));
}
