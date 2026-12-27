import type { PrintedReport, Picture } from "@flawtrail/renderer/docx";
import { wordFile } from "@flawtrail/renderer/docx";
import { imageSize, sniffMime } from "@flawtrail/db";
import { step } from "@flawtrail/telemetry";
import { UNREAD_PICTURE, withPage } from "./pdf";

// The Word file of a report. It is made from what the web app gives the print
// view for the same token, so the same rules decide what is in it as in the
// PDF. Its pictures come from there too, and from nowhere else.

const TIMEOUT_MS = 90_000;
/** Pixels of the longest side of a picture that is drawn again: sharp on paper as wide as the page. */
const LONGEST = 2400;
/** Above these, a picture is drawn again smaller, or left out: it would fill the memory of whoever opens the file. */
const LARGE_BYTES = 3 * 1024 * 1024;
const LARGE_SIDE = 4000;
const MAX_PIXELS = 100_000_000;
/** All of them together: a file of up to 80 MB can be kept (ASSET_LIMITS in packages/db). Many share the room there is. */
const ALL_BYTES = 60 * 1024 * 1024;
/** Less than this is hard to read. */
const SHORTEST = 1100;
const AT_ONCE = 20;

export async function renderDocx(origin: string, engagementId: string, query: URLSearchParams): Promise<{ file: Buffer }> {
  const res = await step("load the report", {}, () => fetch(`${origin}/api/print/${encodeURIComponent(engagementId)}?${query}`, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }));
  if (!res.ok) throw new Error(`The report answered ${res.status}.`);
  const report = (await res.json()) as PrintedReport;
  const delivered = report.versions.find((v) => String(v.number) === query.get("v"));
  const file = await step("write the file", {}, () =>
    wordFile(report, {
      assetUrl: (id) => `/api/assets/${encodeURIComponent(id)}?pt=${encodeURIComponent(query.get("pt") ?? "")}`,
      pictures: (sources) => step("load the pictures", {}, () => loadPictures(sources, origin)),
      now: delivered && new Date(delivered.date),
    }),
  );
  return { file: Buffer.from(file) };
}

/** The file at an address in the report: an upload, or a picture written out in place. Null when it isn't there. */
async function read(src: string, origin: string): Promise<Buffer | null> {
  const url = new URL(src, origin);
  if (url.protocol !== "data:" && (url.origin !== new URL(origin).origin || !/^\/api\/assets\/[\w-]+$/.test(url.pathname))) return null;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status >= 500) throw new Error(UNREAD_PICTURE);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

/** The report's pictures as Word can show them. */
export async function loadPictures(sources: string[], origin: string, draw: typeof redraw = redraw, most = ALL_BYTES): Promise<Map<string, Picture>> {
  const out = new Map<string, Picture>();
  const waiting: { src: string; mime: string; data: Buffer }[] = [];
  const drawWaiting = async () => {
    if (waiting.length) for (const [src, picture] of await draw(waiting.splice(0), LONGEST)) out.set(src, picture);
  };
  for (const src of sources) {
    // So that the large ones are never all in memory.
    if (waiting.length >= AT_ONCE) await drawWaiting();
    const data = await read(src, origin);
    const mime = data && sniffMime(data);
    if (!data || !mime?.startsWith("image/")) continue;
    const size = imageSize(data, mime);
    if (mime === "image/svg+xml") waiting.push({ src, mime, data: await withItsPictures(data, origin) });
    else if (!size || !size.width || !size.height || size.width * size.height > MAX_PIXELS) continue;
    else if (asItIs(data, mime, size)) out.set(src, { type: mime === "image/png" ? "png" : "jpg", data, ...size });
    else waiting.push({ src, mime, data });
  }
  await drawWaiting();
  for (let longest = LONGEST; longest > SHORTEST; ) {
    const all = [...out.values()].reduce((n, p) => n + p.data.length, 0);
    if (all <= most) break;
    longest = Math.max(SHORTEST, Math.floor(longest * Math.sqrt(most / all) * 0.95));
    const smaller = await draw([...out].map(([src, p]) => ({ src, mime: p.type === "png" ? "image/png" : "image/jpeg", data: Buffer.from(p.data) })), longest);
    // On the page it takes the same room as before.
    for (const [src, { type, data }] of smaller) if (data.length < out.get(src)!.data.length) out.set(src, { ...out.get(src)!, type, data });
  }
  return out;
}

/** Word shows PNG and JPEG. What a camera wrote in a JPEG stays out: where it was, and which side is up, which Word doesn't look at. */
const asItIs = (data: Buffer, mime: string, { width, height }: { width: number; height: number }) =>
  data.length <= LARGE_BYTES && Math.max(width, height) <= LARGE_SIDE && (mime === "image/png" || (mime === "image/jpeg" && !data.subarray(0, 65_536).includes("Exif\0")));

/** An SVG shown as a picture loads nothing, so uploads in it are written out in place. */
async function withItsPictures(svg: Buffer, origin: string): Promise<Buffer> {
  let text = svg.toString("utf8");
  for (const [whole, address] of text.matchAll(/href="(\/api\/assets\/[^"]+)"/g)) {
    const data = await read(address!.replace(/&#38;|&amp;/g, "&"), origin);
    const mime = data && sniffMime(data);
    if (data && mime?.startsWith("image/")) text = text.replace(whole, `href="data:${mime};base64,${data.toString("base64")}"`);
  }
  return Buffer.from(text);
}

/** Pictures drawn again by Chrome, which loads nothing else meanwhile. What it can't read is left out. */
async function redraw(pictures: { src: string; mime: string; data: Buffer }[], longest: number): Promise<Map<string, Picture>> {
  const out = new Map<string, Picture>();
  await withPage(
    () => false,
    async (page) => {
      for (const { src, mime, data } of pictures) {
        const drawn = await page.evaluate(
          async (address, vector, flat, longest) => {
            const img = new Image();
            img.src = address;
            const read = await img.decode().then(
              () => true,
              () => false,
            );
            const { naturalWidth: width, naturalHeight: height } = img;
            if (!read || !width || !height) return null;
            const fits = longest / Math.max(width, height);
            const scale = vector ? fits : Math.min(fits, 1);
            // In one go: tsx gives a function with a name something the page doesn't have.
            const [whole, small] = [[width * scale, height * scale] as const, [64, 64] as const].map(([w, h]) => {
              const canvas = document.createElement("canvas");
              canvas.width = Math.max(Math.round(w), 1);
              canvas.height = Math.max(Math.round(h), 1);
              const g = canvas.getContext("2d")!;
              g.imageSmoothingQuality = "high";
              g.drawImage(img, 0, 0, canvas.width, canvas.height);
              return { canvas, g };
            });
            // A photo is far smaller as a JPEG, which can't be see-through.
            const solid = !flat && small!.g.getImageData(0, 0, 64, 64).data.every((n, i) => i % 4 !== 3 || n === 255);
            return { width, height, url: whole!.canvas.toDataURL(solid ? "image/jpeg" : "image/png", 0.92) };
          },
          `data:${mime};base64,${data.toString("base64")}`,
          mime === "image/svg+xml",
          mime === "image/svg+xml" || mime === "image/gif",
          longest,
        );
        if (drawn) out.set(src, { type: drawn.url.startsWith("data:image/png") ? "png" : "jpg", data: Buffer.from(drawn.url.split(",")[1]!, "base64"), width: drawn.width, height: drawn.height });
      }
    },
  );
  return out;
}
