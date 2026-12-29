import { fitPictures, imageSize, type ReportPicture } from "@flawtrail/core";
import { assetType } from "@flawtrail/plugin-kit/theme";
import type { Picture } from "@flawtrail/renderer/docx";
import { UNREAD_PICTURE } from "./pdf";
import { MAX_PIXELS, type Painter } from "./pictures";

// The pictures of a report for its Word file: from the uploads of the server at `origin`,
// and from nowhere else, as Word can show them.

const TIMEOUT_MS = 90_000;
/** All of them together: a file of up to 80 MB can be kept (ASSET_LIMITS in packages/db). */
const ALL_BYTES = 60 * 1024 * 1024;
/** For one page of Chrome, and so that the large ones are never all in memory. */
const AT_ONCE = 20;
const SIDE_BY_SIDE = 4;

/** The file at an address in the report: an upload, or a picture written out in place. Null when it isn't there. */
async function read(src: string, origin: string): Promise<Buffer | null> {
  const url = new URL(src, origin);
  if (url.protocol !== "data:" && (url.origin !== new URL(origin).origin || !/^\/api\/assets\/[\w-]+$/.test(url.pathname))) return null;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status >= 500) throw new Error(UNREAD_PICTURE);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

export type PictureSource = { src: string; mime: string; data: Buffer };
/** Draws pictures again with at most so many pixels. What can't be read isn't in the answer. */
export type Redraw = (pictures: PictureSource[], pixels: number, small: boolean) => Promise<Map<string, Picture>>;
/** Without `data` it goes in as it is, and is read again at the end. */
type WordPicture = ReportPicture & Pick<Picture, "width" | "height" | "type"> & { data?: Uint8Array };

/** An upload as Chrome can draw it: a drawing has the uploads in it written out. */
async function source(src: string, origin: string): Promise<PictureSource | null> {
  const data = await read(src, origin);
  const mime = data && assetType(data);
  if (!data || !mime?.startsWith("image/")) return null;
  return { src, mime, data: mime === "image/svg+xml" ? await withItsPictures(data, origin) : data };
}

/** The report's pictures as Word can show them. What is drawn again, and how, is in core (report-pictures.ts). */
export async function loadPictures(sources: string[], origin: string, draw: Redraw, most = ALL_BYTES): Promise<Map<string, Picture>> {
  const pictures = new Map<string, WordPicture>();
  let held = 0;
  for (const src of sources) {
    const found = await source(src, origin);
    if (!found) continue;
    const { mime, data } = found;
    const size = mime === "image/svg+xml" ? { width: 1, height: 1 } : imageSize(data, mime);
    if (!size || !size.width || !size.height || size.width * size.height > MAX_PIXELS) continue;
    const kept = held + data.length <= most;
    if (kept) held += data.length;
    pictures.set(src, { ...size, type: mime === "image/png" ? "png" : "jpg", weight: data.length, pixels: size.width * size.height, jpeg: mime === "image/jpeg", anew: !asItIs(data, mime), ...(kept && { data }) });
  }
  await fitPictures(pictures, most, async (which, pixels, small) => {
    const made = new Map<string, WordPicture>();
    for (let i = 0; i < which.length; i += AT_ONCE) {
      const list = (await Promise.all(which.slice(i, i + AT_ONCE).map((src) => source(src, origin)))).filter((s) => !!s);
      for (const [src, p] of await draw(list, pixels, small)) {
        const now = imageSize(Buffer.from(p.data), p.type === "png" ? "image/png" : "image/jpeg") ?? p;
        made.set(src, { ...p, weight: p.data.length, pixels: now.width * now.height, jpeg: p.type === "jpg" });
      }
    }
    return made;
  });
  const out = new Map<string, Picture>();
  for (const [src, { type, width, height, data, anew }] of pictures) {
    // Word can't show it and Chrome couldn't read it.
    if (anew) continue;
    const file = data ?? (await read(src, origin));
    if (file) out.set(src, { type, data: file, width, height });
  }
  return out;
}

/** Word shows PNG and JPEG. What a camera wrote in a JPEG stays out: where it was, and which side is up, which Word doesn't look at. */
const asItIs = (data: Buffer, mime: string) => mime === "image/png" || (mime === "image/jpeg" && !data.subarray(0, 65_536).includes("Exif\0"));

/** An SVG shown as a picture loads nothing, so uploads in it are written out in place. */
async function withItsPictures(svg: Buffer, origin: string): Promise<Buffer> {
  let text = svg.toString("utf8");
  for (const [whole, address] of text.matchAll(/href="(\/api\/assets\/[^"]+)"/g)) {
    const data = await read(address!.replace(/&#38;|&amp;/g, "&"), origin);
    const mime = data && assetType(data);
    if (data && mime?.startsWith("image/")) text = text.replace(whole, `href="data:${mime};base64,${data.toString("base64")}"`);
  }
  return Buffer.from(text);
}

/** Drawn again by Chrome. */
export const redrawWith =
  (withPainter: (work: (paint: Painter) => Promise<void>) => Promise<void>): Redraw =>
  async (pictures, pixels, small) => {
    const out = new Map<string, Picture>();
    await withPainter(async (paint) => {
      const left = [...pictures];
      const next = async () => {
        for (let p = left.shift(); p; p = left.shift()) {
          const drawn = await paint.again(p, { pixels, small, drawing: p.mime === "image/svg+xml" });
          if (drawn) out.set(p.src, { type: drawn.mime === "image/png" ? "png" : "jpg", data: drawn.data, width: drawn.width, height: drawn.height });
        }
      };
      await Promise.all(Array.from({ length: SIDE_BY_SIDE }, next));
    });
    return out;
  };
