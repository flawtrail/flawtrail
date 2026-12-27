import { createHash } from "node:crypto";
import { pdfIsProtected } from "@flawtrail/core";
import { decryptSecret, encryptSecret, randomGroups } from "@flawtrail/db";

// The password on the PDFs of an engagement. Files are kept without one, encrypted
// like everything else that is stored, and get it on their way out. So a new password
// counts for versions that were delivered before too, and nothing has to be made again.

/** Sixteen letters and digits nobody mixes up, to read aloud and type: about 79 bits. */
export const newPdfPassword = () => randomGroups(4, 4);

export interface PdfLock {
  password: string;
  /** Another one for every password, and says nothing about it. */
  tag: string;
}

/** The password of an engagement's PDFs, or null when they have none. It is made the first time somebody needs it. */
export async function pdfLock(engagementId: string): Promise<PdfLock | null> {
  const [org, engagement] = await Promise.all([orgSettings(), prisma.engagement.findUnique({ where: { id: engagementId }, select: { pdfProtected: true } })]);
  if (!engagement) notFound("That engagement");
  if (!pdfIsProtected(org.pdfPasswords, engagement.pdfProtected)) return null;
  const find = () => prisma.pdfPassword.findUnique({ where: { engagementId }, select: { password: true } });
  let stored = await find();
  if (!stored) {
    // Two at once: the first one counts, and both read that one.
    await prisma.pdfPassword.createMany({ data: { engagementId, password: encryptSecret(newPdfPassword()) }, skipDuplicates: true });
    stored = await find();
  }
  const kept = stored?.password ?? "";
  let password = "";
  try {
    password = decryptSecret(kept);
  } catch (e) {
    console.error("[pdf] a password can't be read", (e as Error).message);
  }
  if (!password) throw createError({ statusCode: 409, statusMessage: "The password for these PDFs can't be read any more, so no PDF goes out. Make a new one in the settings of the engagement." });
  return { password, tag: createHash("sha256").update(kept).digest("base64url").slice(0, 16) };
}

/** The lock for a stored PDF of a report. */
export async function lockFor(asset: { id: string; engagementId: string | null }): Promise<PdfLock | null> {
  if (asset.engagementId) return pdfLock(asset.engagementId);
  // From before files said whose they are, and not found when the database was updated.
  if ((await orgSettings()).pdfPasswords === "never") return null;
  throw createError({ statusCode: 409, statusMessage: "This PDF is too old to say which engagement it is of, so it can't get its password. Download the report again." });
}

let last: Promise<unknown> = Promise.resolve();

/**
 * The same PDF, encrypted with AES-256 as PDF 2.0 describes it. One at a time: a report with
 * many pictures takes a second of work and several times its size in memory.
 */
export function protectPdf(file: Uint8Array, password: string): Promise<Buffer> {
  const mine = last.then(() => encrypt(file, password));
  last = mine.catch(() => undefined);
  return mine;
}

async function encrypt(file: Uint8Array, password: string): Promise<Buffer> {
  const { PDF } = await import("@libpdf/core");
  const pdf = await PDF.load(file);
  if (pdf.isEncrypted) throw new Error("This PDF has a password of its own.");
  pdf.upgradeVersion("2.0");
  // Without a second, "owner" password it makes up a random one that nobody gets.
  pdf.setProtection({ userPassword: password, algorithm: "AES-256" });
  // Its streams are packed already.
  const made = await pdf.save({ compressStreams: false });
  const out = Buffer.from(made.buffer, made.byteOffset, made.byteLength);
  if (!out.includes("/Encrypt")) throw new Error("The PDF came out without its password.");
  return out;
}

const isPdf = (file: Buffer) => file.subarray(0, 1024).includes("%PDF-");

/** Something made of an engagement, as it may leave: a PDF gets the password, anything else stays as it is. */
export async function asItLeaves(file: Buffer, engagementId: string): Promise<Buffer> {
  const lock = isPdf(file) ? await pdfLock(engagementId) : null;
  return lock ? protectPdf(file, lock.password) : file;
}
