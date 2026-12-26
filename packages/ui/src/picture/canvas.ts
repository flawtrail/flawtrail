import { averageBlocks, blocksFor, smoothBlocks, type Blocks } from "./blur";
import { arrowShape, inOrder, lineWidth, pixelsOf, type Mark, type Rect, type Size } from "./marks";
import { isMoving } from "./moving";

// Reading a picture, and making a new one from its pixels and the marks. The
// new one is drawn from nothing: no layer, no metadata and no pixel of what is
// hidden goes along.

/** More than browsers handle well: 100 million pixels are 400 MB before anything is drawn. */
const MOST_PIXELS = 100_000_000;
const LONGEST_SIDE = 32_000;
/** Of the picture under a blur, enough is looked at to know its average. */
const SAMPLE_SIDE = 512;

/** Something to tell the person, in words for them. */
export class PictureError extends Error {}

export interface OpenPicture extends Size {
  /** The picture as pixels, right way up. Never drawn on. */
  pixels: HTMLCanvasElement;
  /** What to show under the marks: an object URL. */
  url: string;
  type: string;
  /** It moved; only its first frame is here. */
  moved: boolean;
}

const context = (canvas: HTMLCanvasElement) => canvas.getContext("2d", { willReadFrequently: true });

function canvasOf(width: number, height: number): HTMLCanvasElement {
  return Object.assign(document.createElement("canvas"), { width, height });
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Let go of a canvas at once. Phones allow only so much memory for all of them. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0;
}

const tooLarge = (s: Size) => new PictureError(`This picture is ${s.width} × ${s.height} pixels, which is more than this browser can edit. Crop it to the part that matters first.`);

export async function openPicture(file: Blob): Promise<OpenPicture> {
  const url = URL.createObjectURL(file);
  try {
    // Its size comes first: unpacking a picture that is far too large can take the whole tab down.
    const image = new Image();
    image.src = url;
    await new Promise((resolve, reject) => ((image.onload = resolve), (image.onerror = reject))).catch(() => {
      throw new PictureError("This browser can't open that picture. Save it as PNG or JPEG and try again.");
    });
    const fits = (s: Size) => s.width * s.height <= MOST_PIXELS && Math.max(s.width, s.height) <= LONGEST_SIDE;
    const said = { width: image.naturalWidth, height: image.naturalHeight };
    if (!fits(said)) throw tooLarge(said);
    // Not the <img>: that one gives a smaller size when the metadata asks for it.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
      throw tooLarge(said);
    });
    const { width, height } = bitmap;
    if (!fits(bitmap)) throw tooLarge(bitmap);
    const pixels = canvasOf(width, height);
    const g = context(pixels);
    if (!g || !holds(g, width, height)) throw tooLarge(bitmap);
    g.drawImage(bitmap, 0, 0);
    bitmap.close();
    const moved = isMoving(new Uint8Array(await file.arrayBuffer()));
    const still = moved ? await toBlob(pixels, "image/png") : null;
    if (!still) return { pixels, width, height, url, type: file.type, moved };
    URL.revokeObjectURL(url);
    return { pixels, width, height, url: URL.createObjectURL(still), type: file.type, moved };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export function closePicture(p: OpenPicture) {
  URL.revokeObjectURL(p.url);
  release(p.pixels);
}

/**
 * Whether a canvas keeps what is drawn on it. Past its limit a browser says
 * nothing and draws nothing, and some privacy settings hand out noise instead of
 * the picture. Either would save a ruined picture over a good one.
 */
function holds(g: CanvasRenderingContext2D, width: number, height: number): boolean {
  const [w, h] = [Math.min(8, width), Math.min(8, height)];
  const [x, y] = [width - w, height - h];
  g.fillStyle = "#c86432";
  g.fillRect(x, y, w, h);
  const read = g.getImageData(x, y, w, h).data;
  g.clearRect(x, y, w, h);
  return read.every((v, i) => Math.abs(v - [200, 100, 50, 255][i % 4]!) <= 2);
}

/**
 * The blocks of every blur. They are measured in the order they are painted, on
 * what the marks before them left, black included: an area that is hidden twice
 * tells no more than one that is hidden once.
 */
export function blurredBlocks(picture: OpenPicture, marks: Mark[]): Map<number, Blocks> {
  const found = new Map<number, Blocks>();
  const black = marks.filter((m) => m.kind === "blackout").map((m) => pixelsOf(m, picture));
  const before: { at: Rect; blocks: Blocks }[] = [];
  for (const m of inOrder(marks).filter((m) => m.kind === "blur")) {
    const at = pixelsOf(m, picture);
    const scale = Math.min(1, SAMPLE_SIDE / Math.max(at.width, at.height));
    const sample = canvasOf(Math.max(1, Math.round(at.width * scale)), Math.max(1, Math.round(at.height * scale)));
    const g = context(sample)!;
    g.drawImage(picture.pixels, at.x, at.y, at.width, at.height, 0, 0, sample.width, sample.height);
    const here = (r: Rect): [number, number, number, number] => {
      const x = Math.floor((r.x - at.x) * scale);
      const y = Math.floor((r.y - at.y) * scale);
      return [x, y, Math.ceil((r.x + r.width - at.x) * scale) - x, Math.ceil((r.y + r.height - at.y) * scale) - y];
    };
    for (const b of before.filter((b) => overlap(b.at, at))) {
      const small = blurCanvas(b.blocks, 32, 32);
      g.drawImage(small, ...here(b.at));
      release(small);
    }
    for (const r of black.filter((r) => overlap(r, at))) g.fillRect(...here(r));
    const blocks = averageBlocks(g.getImageData(0, 0, sample.width, sample.height), blocksFor(at.width, at.height));
    release(sample);
    found.set(m.id, blocks);
    before.push({ at, blocks });
  }
  return found;
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export function blurCanvas(blocks: Blocks, width: number, height: number): HTMLCanvasElement {
  const canvas = canvasOf(width, height);
  context(canvas)!.putImageData(new ImageData(smoothBlocks(blocks, width, height), width, height), 0, 0);
  return canvas;
}

/** The picture with its marks, as one new picture: all of it, or what a crop keeps. */
export function flatten(picture: OpenPicture, marks: Mark[]): HTMLCanvasElement {
  const canvas = canvasOf(picture.width, picture.height);
  const g = context(canvas);
  if (!g || !holds(g, picture.width, picture.height)) throw tooLarge(picture);
  g.drawImage(picture.pixels, 0, 0);
  const blurs = blurredBlocks(picture, marks);
  const line = lineWidth(picture);
  for (const m of inOrder(marks)) {
    const { x, y, width, height } = pixelsOf(m, picture);
    if (m.kind === "crop") {
      // The last one, so everything that was painted is in it.
      const kept = canvasOf(width, height);
      context(kept)!.drawImage(canvas, -x, -y);
      release(canvas);
      return kept;
    }
    if (m.kind === "blur") {
      // Put, not drawn: these pixels replace the ones that were there.
      g.putImageData(new ImageData(smoothBlocks(blurs.get(m.id)!, width, height), width, height), x, y);
    } else if (m.kind === "blackout") {
      g.fillStyle = "#000";
      g.fillRect(x, y, width, height);
    } else {
      const shape = new Path2D();
      if (m.kind === "box") shape.rect(x, y, width, height);
      else {
        for (const p of arrowShape(m, line)) shape.lineTo(p.x, p.y);
        shape.closePath();
      }
      // A thin light edge keeps the colour apart from whatever is behind it.
      g.lineJoin = "round";
      g.strokeStyle = EDGE;
      g.lineWidth = m.kind === "box" ? line + edgeWidth(line) * 2 : edgeWidth(line) * 2;
      g.stroke(shape);
      g.strokeStyle = g.fillStyle = m.color;
      g.lineWidth = line;
      if (m.kind === "box") g.stroke(shape);
      else g.fill(shape);
    }
  }
  return canvas;
}

export const EDGE = "rgb(255 255 255 / 0.85)";
export const edgeWidth = (line: number) => Math.max(1, Math.round(line / 4));

/** As a file no larger than `maxBytes`: a photo stays a JPEG, anything else becomes a PNG, or a JPEG when that is too large. */
export async function pictureFile(canvas: HTMLCanvasElement, o: { type: string; name: string; maxBytes: number }): Promise<File> {
  const base = o.name.replace(/\.[a-z0-9]{1,5}$/i, "") || "picture";
  const file = (blob: Blob, ending: string) => new File([blob], `${base}.${ending}`, { type: blob.type });
  const fits = (blob: Blob | null): blob is Blob => !!blob && blob.size <= o.maxBytes;
  if (o.type !== "image/jpeg") {
    const png = await toBlob(canvas, "image/png");
    if (!png) throw tooLarge(canvas);
    if (fits(png)) return file(png, "png");
  }
  // JPEG has no transparency.
  const g = context(canvas)!;
  g.globalCompositeOperation = "destination-over";
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  for (const quality of [0.92, 0.8, 0.65]) {
    const jpeg = await toBlob(canvas, "image/jpeg", quality);
    if (fits(jpeg)) return file(jpeg, "jpg");
  }
  throw new PictureError(`With the marks this picture is larger than ${Math.round(o.maxBytes / 1024 / 1024)} MB. Crop it to the part that matters first.`);
}

/** The marked-up picture as a file to save. */
export async function markedUp(picture: OpenPicture, marks: Mark[], o: { name: string; maxBytes: number }): Promise<File> {
  const canvas = flatten(picture, marks);
  try {
    return await pictureFile(canvas, { ...o, type: picture.type });
  } finally {
    release(canvas);
  }
}
