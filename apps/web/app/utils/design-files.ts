import { DESIGN_PICTURES_MAX, attachmentName, type DesignPicture } from "@flawtrail/core";
import type { PDFDocumentProxy } from "pdfjs-dist";

// Files added to a description in a designer. They stay in the browser until
// it is sent. PDFs are drawn here, page by page, so the person chooses what
// leaves and any provider can read it.

export interface DesignFile {
  id: number;
  name: string;
  file: File;
  /** An object URL of the picture, or of the first page. */
  preview: string;
  /** PDF: how many pages it has, and which ones to send, such as "1-3, 8". */
  pages: number | null;
  range: string;
}
/** One picture as it is sent, and the file to upload should a theme use it. */
export interface DesignUpload extends DesignPicture {
  file: File | null;
}

/** Longest side of what is sent: enough to read small print on a page. */
const SEND_SIDE = 1600;
const PDF_MAX_BYTES = 50 * 1024 * 1024;
/** A cover, the contents and what the text looks like. */
const FIRST_PAGES = 4;
let nextId = 0;

/** Numbers and ranges as pages in order, or null when it isn't a list of pages of this document. */
export function pagesFrom(range: string, count: number): number[] | null {
  const pages = new Set<number>();
  for (const part of range.split(/[,;]/)) {
    const m = /^\s*(\d{1,6})(?:\s*[-–]\s*(\d{1,6}))?\s*$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to < from || to > count) return null;
    for (let p = from; p <= to; p++) pages.add(p);
  }
  return [...pages].sort((a, b) => a - b);
}

/** How many pictures the files come to. */
export const pictureCount = (files: DesignFile[]) => files.reduce((n, f) => n + (f.pages ? (pagesFrom(f.range, f.pages)?.length ?? 0) : 1), 0);

/** What stops these files from being sent, for the person to fix. */
export function filesProblem(files: DesignFile[]): string {
  const bad = files.find((f) => f.pages && !pagesFrom(f.range, f.pages));
  if (bad) return `Write the pages of ${bad.name} as 1-3, 8. It has ${bad.pages}.`;
  const n = pictureCount(files);
  return n > DESIGN_PICTURES_MAX ? `That is ${n} pictures and pages. The assistant can look at ${DESIGN_PICTURES_MAX}.` : "";
}

/**
 * The colours that fill most of a picture, largest first. Greys come from the
 * edges of letters too, so only a few of them count.
 */
export function mainColors(rgba: ArrayLike<number>, max = 8): string[] {
  const groups = new Map<number, { size: number; shades: Map<number, number> }>();
  let seen = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < 200) continue;
    seen++;
    const rgb = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
    const key = rgb & 0xe0e0e0;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { size: 0, shades: new Map() }));
    g.size++;
    g.shades.set(rgb, (g.shades.get(rgb) ?? 0) + 1);
  }
  const parts = (rgb: number) => [rgb >> 16, (rgb >> 8) & 255, rgb & 255] as const;
  const picked: number[] = [];
  let greys = 0;
  for (const g of [...groups.values()].sort((a, b) => b.size - a.size)) {
    if (picked.length >= max || g.size < seen / 1000) break;
    const [top] = [...g.shades].reduce((a, b) => (b[1] > a[1] ? b : a));
    const c = parts(top);
    if (picked.some((p) => parts(p).every((v, i) => Math.abs(v - c[i]!) < 24))) continue;
    if (Math.max(...c) - Math.min(...c) < 16 && ++greys > 3) continue;
    picked.push(top);
  }
  return picked.map((rgb) => `#${rgb.toString(16).padStart(6, "0")}`);
}

function canvasOf(width: number, height: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}

/** The colours of a canvas, and whether it is a light shape on nothing, such as a white logo. */
function look(canvas: HTMLCanvasElement) {
  const small = canvasOf(canvas.width, canvas.height, Math.min(1, 500 / Math.max(canvas.width, canvas.height)));
  const g = small.getContext("2d", { willReadFrequently: true })!;
  // Picks pixels instead of mixing them, which would make up colours.
  g.imageSmoothingEnabled = false;
  g.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = g.getImageData(0, 0, small.width, small.height);
  let light = 0;
  let solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    solid++;
    light += (data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114) / 255;
  }
  return { colors: mainColors(data), lightOnNothing: solid > 0 && solid < (data.length / 4) * 0.95 && light / solid > 0.75 };
}

/** The picture, through an <img>: unlike createImageBitmap it reads SVG, and nothing in it runs or loads. */
async function drawPicture(file: File, url: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {
    throw new Error(`${file.name} isn't a picture this browser can read.`);
  });
  const width = img.naturalWidth || 800;
  const height = img.naturalHeight || 800;
  const scale = SEND_SIDE / Math.max(width, height);
  const canvas = canvasOf(width, height, file.type === "image/svg+xml" ? scale / 2 : Math.min(1, scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function openPdf<T>(file: File, use: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const [pdfjs, { default: workerSrc }] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useSystemFonts: true,
    // Decoders for the pictures in scanned pages (nuxt.config.ts), as plain script: the page's policy allows no WebAssembly.
    wasmUrl: "/_pdf/",
    useWasm: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const doc = await task.promise.catch((e: unknown) => {
      throw new Error(e instanceof pdfjs.PasswordException ? `${file.name} has a password. Save a copy without one.` : `${file.name} couldn't be read as a PDF.`);
    });
    return await use(doc);
  } finally {
    void task.destroy();
  }
}

async function drawPage(doc: PDFDocumentProxy, number: number, side: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(number);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: side / Math.max(size.width, size.height) });
  const canvas = canvasOf(viewport.width, viewport.height, 1);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

/** A dropped, chosen or pasted file. Throws when the assistant can't look at it. */
export async function readDesignFile(file: File): Promise<DesignFile> {
  const base = { id: nextId++, name: file.name, file, range: "" };
  if (/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(file.type)) {
    const preview = URL.createObjectURL(file);
    try {
      await drawPicture(file, preview);
    } catch (e) {
      URL.revokeObjectURL(preview);
      throw e;
    }
    return { ...base, preview, pages: null };
  }
  if (file.type !== "application/pdf") throw new Error(`${file.name} can't be used. Add pictures or PDFs. Word and PowerPoint can save as PDF.`);
  if (file.size > PDF_MAX_BYTES) throw new Error(`${file.name} is too large. PDFs can be up to 50 MB.`);
  return openPdf(file, async (doc) => {
    const first = await drawPage(doc, 1, 240);
    const blob = await new Promise<Blob | null>((resolve) => first.toBlob(resolve));
    return { ...base, preview: blob ? URL.createObjectURL(blob) : "", pages: doc.numPages, range: doc.numPages > 1 ? `1-${Math.min(FIRST_PAGES, doc.numPages)}` : "1" };
  });
}

/** Let go of the previews. */
export function forgetDesignFiles(files: DesignFile[]) {
  for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview);
}

/** The files as pictures to send, in order. */
export async function designUploads(files: DesignFile[]): Promise<DesignUpload[]> {
  const out: DesignUpload[] = [];
  const add = async (canvas: HTMLCanvasElement, f: DesignFile, page: number | null) => {
    const { colors, lightOnNothing } = look(canvas);
    paintBehind(canvas, lightOnNothing ? "#5b6270" : "#fff");
    out.push({ name: f.name.slice(0, 200), page, colors, image: await canvasForAi(canvas, f.name), file: page ? null : f.file });
  };
  for (const f of files) {
    if (!f.pages) await add(await drawPicture(f.file, f.preview), f, null);
    else
      await openPdf(f.file, async (doc) => {
        for (const n of pagesFrom(f.range, doc.numPages) ?? []) await add(await drawPage(doc, n, SEND_SIDE), f, n);
      });
  }
  return out;
}

/** Upload the pictures that a proposal uses, and put them in it. */
export async function placePictures<T>(proposal: T, uploads: DesignUpload[]): Promise<T> {
  const text = JSON.stringify(proposal);
  const placed = new Map<string, string>();
  for (const [i, u] of uploads.entries()) {
    const name = attachmentName(i);
    if (u.file && text.includes(`"${name}"`)) placed.set(name, (await uploadAsset(u.file, "image")).id);
  }
  return placed.size ? (JSON.parse(text, (_, v: unknown) => (typeof v === "string" ? (placed.get(v) ?? v) : v)) as T) : proposal;
}
