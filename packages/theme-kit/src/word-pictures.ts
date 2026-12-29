import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { imageSize } from "@flawtrail/core";
import { assetType } from "@flawtrail/plugin-kit/theme";
import type { Finding } from "./finding";

// The pictures in a Word file as Word will show them, read back from the file that was made.

/** The files in a zip that this program made itself a moment ago. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [method, size, name, extra, comment, start] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const data = zip.subarray(from, from + size);
    out.set(zip.toString("utf8", at + 46, at + 46 + name), method ? inflateRawSync(data) : data);
    at += 46 + name + extra + comment;
  }
  return out;
}

export interface WordPicture {
  /** The file in it: word/document.xml, word/header1.xml. */
  part: string;
  alt: string;
  /** Millimetres. */
  width: number;
  height: number;
  /** Pixels of the file, without what is cropped away. */
  file: { width: number; height: number };
  /** Placed on the page, and not in the text. */
  placed: boolean;
  /** Of the file, to know it again. */
  hash: string;
}

export const hashOfPicture = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

const EMU = 36_000;
const TWIPS = 1440 / 25.4;
const number = (xml: string, tag: string, name: string): number => Number(new RegExp(`<${tag}\\b[^>]*\\b${name}="(-?\\d+)"`).exec(xml)?.[1] ?? 0);
const plain = (xml: string): string => xml.replace(/&(amp|lt|gt|quot|apos);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[n]!);

interface Size {
  width: number;
  height: number;
}
/** What is in a Word file. In millimetres. */
export interface WordPictures {
  pictures: WordPicture[];
  page: Size;
  /** Inside the margins. */
  text: Size;
}

export function readWord(file: Buffer): WordPictures {
  const parts = unzip(file);
  const text = (name: string) => parts.get(name)?.toString("utf8") ?? "";
  const pictures: WordPicture[] = [];
  for (const part of [...parts.keys()].filter((n) => /^word\/(?:document|header\d*|footer\d*)\.xml$/.test(n))) {
    const rels = new Map(Array.from(text(part.replace("word/", "word/_rels/").concat(".rels")).matchAll(/<Relationship\b[^>]*>/g), ([r]) => [/\bId="([^"]+)"/.exec(r)?.[1], /\bTarget="([^"]+)"/.exec(r)?.[1]]));
    for (const [drawing] of text(part).matchAll(/<w:drawing>.*?<\/w:drawing>/gs)) {
      const target = rels.get(/\br:embed="([^"]+)"/.exec(drawing)?.[1]);
      const data = target && parts.get(target.startsWith("/") ? target.slice(1) : `word/${target}`);
      if (!data) continue;
      const size = imageSize(data, assetType(data) ?? "");
      if (!size) continue;
      const cut = (a: string, b: string) => 1 - (number(drawing, "a:srcRect", a) + number(drawing, "a:srcRect", b)) / 100_000;
      pictures.push({
        part, placed: drawing.includes("<wp:anchor"), hash: hashOfPicture(data),
        alt: plain(/<wp:docPr\b[^>]*\bdescr="([^"]*)"/.exec(drawing)?.[1] ?? ""),
        width: number(drawing, "wp:extent", "cx") / EMU, height: number(drawing, "wp:extent", "cy") / EMU,
        file: { width: size.width * cut("l", "r"), height: size.height * cut("t", "b") },
      });
    }
  }
  const document = text("word/document.xml");
  const mm = (tag: string, name: string) => number(document, tag, `w:${name}`) / TWIPS;
  const page = { width: mm("w:pgSz", "w"), height: mm("w:pgSz", "h") };
  return { pictures, page, text: { width: page.width - mm("w:pgMar", "left") - mm("w:pgMar", "right"), height: page.height - mm("w:pgMar", "top") - mm("w:pgMar", "bottom") } };
}

/** How much larger than in the PDF a picture may be in Word before somebody should know. */
const LARGER = 1.6;

/** What is wrong with them. `known` is a picture of the theme, by the hash of its file, with its size in the PDF. */
export function wordFindings({ pictures, page, text }: WordPictures, known: (hash: string) => { name: string; inPdf?: Size } | undefined): Finding[] {
  const found: Finding[] = [];
  for (const p of pictures) {
    const where = p.part.includes("header") ? "header" : p.part.includes("footer") ? "footer" : "text";
    const asset = known(p.hash);
    const name = asset?.name ?? (p.alt || "A picture");
    const size = `${Math.round(p.width)} by ${Math.round(p.height)} mm`;
    const say = (message: string, fix: string) => found.push({ kind: "word-picture", element: name, message: `In the ${where}: ${name} ${message}`, fix });

    const shape = p.file.width / p.file.height;
    if (Math.abs(Math.log(p.width / p.height / shape)) > 0.04) {
      const swapped = Math.abs(Math.log((p.width / p.height) * shape)) < 0.05;
      say(`is out of proportion. It stands ${size}, and its file is ${Math.round(p.file.width)} by ${Math.round(p.file.height)}${swapped ? ": width and height are the wrong way round" : ""}.`, "Give the picture a width and a height as attributes that fit its file.");
      continue;
    }
    const room = p.placed ? page : text;
    if (p.width > room.width * 1.01 || p.height > room.height * 1.01) say(`is larger than the page has room for (${size}).`, 'Give it a smaller width and height as attributes: <img width="160" height="40">. Word doesn\'t read styles.css.');
    else if (where !== "text" && p.height > page.height * 0.15) say(`is ${Math.round(p.height)} mm high, on every page.`, "Give it a smaller width and height as attributes. Word doesn't read styles.css.");
    else if (asset?.inPdf?.width && p.width > asset.inPdf.width * LARGER && p.width > 25) {
      const { width, height } = asset.inPdf;
      const px = (width * 96) / 25.4;
      say(`is ${size}, and ${Math.round(width)} by ${Math.round(height)} mm in the PDF.`, `Give it the same size as attributes: <img width="${Math.round(px)}" height="${Math.round(px / shape)}">. Word doesn't read styles.css.`);
    }
  }
  return found;
}
