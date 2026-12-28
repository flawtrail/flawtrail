import { CAPTURE_MIME, OTHER_FILE_MAX, TEXT_MIME, UNKNOWN_MIME, otherFile, unknownName } from "@flawtrail/core";
import { getPrisma } from "./client";
import type { Prisma } from "./generated/client";
import { AssetError } from "./files/error";
import { holdPath } from "./files/hold";
import { askForLight, removeLight } from "./files/light";
import { ASSET_PATH, find, places } from "./files/places";
import { HEAD_BYTES, seal, sealedState, sha256, unseal } from "./files/seal";

// Uploaded files (images, logos, fonts, evidence) and reports made into files,
// deduplicated by content hash. Encrypted before they are stored (files/seal.ts)
// in the folder UPLOADS_DIR or an S3 bucket (files/places.ts). Shared by the web
// app and the worker; nothing else reads or writes them. The type is decided
// from the bytes, never from the file name. Only evidence that isn't a picture or a
// PDF needs a name that fits as well (evidence-files.ts in core).

/**
 * evidence: files attached to findings — served only to people who can see the finding, and never as
 * what they are unless it is a picture or a PDF.
 * pdf, docx: reports. A Word file is for whoever asked for it, and goes again after a day.
 */
export type AssetKind = "image" | "font" | "logo" | "pdf" | "docx" | "evidence";

export const ASSET_LIMITS: Record<AssetKind, number> = { image: 15 * 1024 * 1024, logo: 5 * 1024 * 1024, font: 6 * 1024 * 1024, pdf: 80 * 1024 * 1024, docx: 80 * 1024 * 1024, evidence: 25 * 1024 * 1024 };

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function sniffMime(buf: Buffer): string | null {
  const hex = buf.subarray(0, 12).toString("hex");
  if (hex.startsWith("89504e470d0a1a0a")) return "image/png";
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (hex.startsWith("47494638")) return "image/gif";
  if (hex.startsWith("52494646") && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (hex.startsWith("774f4632")) return "font/woff2";
  if (hex.startsWith("774f4646")) return "font/woff";
  if (hex.startsWith("00010000") || hex.startsWith("74727565")) return "font/ttf";
  if (hex.startsWith("4f54544f")) return "font/otf";
  if (hex.startsWith("25504446")) return "application/pdf";
  if (hex.startsWith("504b0304")) return buf.includes("[Content_Types].xml") && buf.includes("word/document.xml") ? DOCX : null;
  const head = buf.subarray(0, 512).toString("utf8").trimStart().toLowerCase();
  if ((head.startsWith("<svg") || head.startsWith("<?xml")) && head.includes("<svg")) return "image/svg+xml";
  return null;
}

function kindAllows(kind: AssetKind, mime: string): boolean {
  if (kind === "font") return mime.startsWith("font/");
  if (kind === "pdf") return mime === "application/pdf";
  if (kind === "docx") return mime === DOCX;
  if (kind === "evidence") return mime === "application/pdf" || (mime.startsWith("image/") && mime !== "image/svg+xml");
  return mime.startsWith("image/");
}

export function imageSize(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === "image/png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (mime === "image/gif") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (mime === "image/webp") {
      const chunk = buf.subarray(12, 16).toString("ascii");
      if (chunk === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === "VP8L") {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
    }
    if (mime === "image/jpeg") {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1]!;
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** What a file is kept as. Refuses what this kind of upload can't be, unless evidence can be `anything`. */
function typeFor(buf: Buffer, kind: AssetKind, name: string, anything = false): string {
  const mime = sniffMime(buf);
  if (mime && kindAllows(kind, mime)) return mime;
  if (kind === "evidence") {
    const other = otherFile(name, buf);
    if (anything && ("why" in other || buf.length > OTHER_FILE_MAX)) return UNKNOWN_MIME;
    if ("why" in other) throw new AssetError(415, other.why);
    if (buf.length > OTHER_FILE_MAX) throw new AssetError(413, `That file is too large. Text files and network captures can be ${OTHER_FILE_MAX / 1024 / 1024} MB: use the part that shows the problem.`);
    return other.mime;
  }
  const want = kind === "font" ? "a WOFF2, WOFF, TTF or OTF font" : kind === "pdf" ? "a PDF" : kind === "docx" ? "a Word file" : "a PNG, JPEG, GIF, WebP or SVG image";
  throw new AssetError(415, `That file isn't ${want}.`);
}

/**
 * Validate and store a file; returns the (possibly existing) Asset row.
 * `anything`: evidence that somebody outside sent, so what Flawtrail doesn't
 * know is kept too, only for downloading.
 */
export async function storeAsset(buf: Buffer, o: { kind: AssetKind; originalName?: string; userId: string | null; engagementId?: string | null; anything?: boolean }) {
  if (buf.length > ASSET_LIMITS[o.kind]) throw new AssetError(413, `That file is too large (max ${Math.round(ASSET_LIMITS[o.kind] / 1024 / 1024)} MB).`);
  const mime = typeFor(buf, o.kind, o.originalName ?? "", o.anything);
  const other = [TEXT_MIME, CAPTURE_MIME, UNKNOWN_MIME].includes(mime);
  const named = o.originalName ?? "";
  // The end of a long name, because that says what it is.
  const originalName = (mime === UNKNOWN_MIME ? unknownName(named) : named).slice(-200);
  const prisma = getPrisma();
  const hash = sha256(buf);
  // Evidence is read by whoever may read where it is attached, and a Word file by whoever asked for it, so the same one from somebody else is a record of its own.
  // What isn't shown as what it is goes by its name, so with another name it is another file.
  const existing = await prisma.asset.findFirst({ where: { sha256: hash, kind: o.kind, engagementId: o.engagementId ?? null, ...((o.kind === "evidence" || o.kind === "docx") && { createdById: o.userId }), ...(other && { originalName }) } });
  const { main, before } = places();
  if (existing) {
    // After a lost folder or key, uploading a file again brings it back.
    const head = (await main.head(existing.path, HEAD_BYTES)) ?? (await before?.head(existing.path, HEAD_BYTES));
    if (!head || ["other-key", "broken"].includes(sealedState(head))) await main.write(existing.path, seal(existing.path, buf));
    return existing;
  }
  // The path never has an ending that somebody chose.
  const ext = mime === DOCX ? "docx" : other ? { [TEXT_MIME]: "txt", [CAPTURE_MIME]: "pcap" }[mime] ?? "bin" : mime.split("/")[1]!.replace("svg+xml", "svg").replace("jpeg", "jpg");
  const path = `${o.kind}/${hash.slice(0, 2)}/${hash}.${ext}`;
  const size = mime.startsWith("image/") ? imageSize(buf, mime) : null;
  // The record first, and never while the same file is being deleted: whoever deletes it then sees that it is still needed.
  const [, asset] = await prisma.$transaction([
    holdPath(prisma, path),
    prisma.asset.create({
      data: { kind: o.kind, mime, size: buf.length, sha256: hash, path, originalName, width: size?.width ?? null, height: size?.height ?? null, createdById: o.userId, engagementId: o.engagementId ?? null },
    }),
  ]);
  try {
    await main.write(path, seal(path, buf));
  } catch (e) {
    await prisma.asset.delete({ where: { id: asset.id } }).catch(() => undefined);
    throw e;
  }
  // Somebody is going to look at it. If this fails, the first look asks again.
  if (o.kind === "evidence" || o.engagementId) await askForLight(asset).catch(() => undefined);
  return asset;
}

/** A part of an engagement that is locked away (src/lock). Already encrypted, with a key we don't have. */
export async function storeLockedPart(part: Buffer, o: { engagementId: string; name: string }): Promise<string> {
  const prisma = getPrisma();
  const hash = sha256(part);
  const path = `locked/${hash.slice(0, 2)}/${hash}.part`;
  // As above: the record first. What a crash leaves behind is found by it.
  const [, asset] = await prisma.$transaction([
    holdPath(prisma, path),
    prisma.asset.create({ data: { kind: "locked", mime: "application/octet-stream", size: part.length, sha256: hash, path, originalName: o.name, engagementId: o.engagementId } }),
  ]);
  await places().main.write(path, seal(path, part));
  return asset.id;
}

/** Puts an original back where a record that is about to return expects it. */
export async function putAssetFile(path: string, data: Buffer): Promise<void> {
  if (!ASSET_PATH.test(path)) throw new AssetError(400, "Bad path");
  await places().main.write(path, seal(path, data));
}

/** The original content of a file. Only paths that `storeAsset` makes lead anywhere. */
export async function readAssetFile(path: string): Promise<Buffer> {
  if (!ASSET_PATH.test(path)) throw new AssetError(400, "Bad path");
  const stored = await find(places(), path);
  if (!stored) throw new AssetError(404, "That file isn't in the storage any more.");
  return unseal(path, stored);
}

/**
 * Delete a piece of evidence for good, once nothing shows it any more. False
 * when something still does: a finding, a report in the inbox, or a report
 * that was delivered with it. When the storage doesn't let go of the file, this
 * throws and the record stays, so it can be tried again.
 */
export async function removeUnusedEvidence(id: string): Promise<boolean> {
  const prisma = getPrisma();
  const asset = await prisma.asset.findUnique({ where: { id }, select: { kind: true, path: true } });
  if (asset?.kind !== "evidence") return false;
  const [delivered] = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM "ReportVersion" WHERE strpos("data"::text, ${id}) > 0 OR strpos("content"::text, ${id}) > 0 LIMIT 1`;
  if (delivered) return false;
  return prisma.$transaction(
    async (tx) => {
      const { count } = await tx.asset.deleteMany({ where: { id, evidence: { none: {} }, inbox: { none: {} }, reports: { none: {} } } });
      if (count) await removeUnneededFile(tx, asset.path);
      return count > 0;
    },
    { timeout: 60_000 },
  );
}

/** Word files of reports are made again whenever somebody asks, so they are only kept for a day. */
export async function tidyWordFiles(): Promise<void> {
  const prisma = getPrisma();
  const old = await prisma.asset.findMany({ where: { kind: "docx", createdAt: { lt: new Date(Date.now() - 86_400_000) } }, select: { id: true, path: true }, take: 100 });
  for (const { id, path } of old)
    await prisma.$transaction(
      async (tx) => {
        await tx.asset.deleteMany({ where: { id } });
        await removeUnneededFile(tx, path);
      },
      { timeout: 60_000 },
    );
}

/** The same picture uploaded by somebody else is another row with the same file: it goes with the last one. */
export async function removeUnneededFile(tx: Prisma.TransactionClient, path: string): Promise<void> {
  await holdPath(tx, path);
  if (await tx.asset.count({ where: { path } })) return;
  await removeLight(tx, path);
  const { main, before } = places();
  await main.remove(path);
  await before?.remove(path);
}

/** The files of records that are gone. */
export async function removeUnneededFiles(paths: string[]): Promise<void> {
  for (const path of new Set(paths)) await getPrisma().$transaction((tx) => removeUnneededFile(tx, path), { timeout: 60_000 });
}
