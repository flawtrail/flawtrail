// Which files can be evidence. Pictures and PDFs are known by their first bytes
// (packages/db/src/storage.ts) and can be shown. Everything else is only ever kept,
// downloaded and read as plain text: a page or a script that proves something could
// also do something. It needs a name that is in these lists and content that fits it.
// What somebody sends along with a report, which a plugin brings, can be anything.
// Of that Flawtrail says nothing but its name, and it is only for downloading.

/** Text, by the ending of its name. What Windows starts at a double click isn't here, apart from scripts for the web. */
const TEXT =
  "txt text log md markdown csv tsv json jsonl ndjson har sarif xml nessus svg yaml yml toml ini conf cfg properties html htm css js mjs cjs ts jsx tsx vue php phtml asp aspx jsp erb py rb pl lua go rs java kt cs c h cpp swift scala sql graphql proto sh bash zsh fish ps1 psm1 nse yar yara rules sol tf patch diff http req res request response nmap gnmap eml mbox ics vcf ldif pem crt csr".split(" ");
/** Network traffic, by the first four bytes: libpcap in either byte order and with nanoseconds, and pcapng. */
const CAPTURE = "pcap pcapng cap".split(" ");
const CAPTURE_STARTS = ["d4c3b2a1", "a1b2c3d4", "4d3cb2a1", "a1b23c4d", "0a0d0d0a"];
/** Endings that a file Flawtrail knows nothing about may keep, next to the ones above: no computer runs them. */
const HARMLESS = "png jpg jpeg gif webp avif heic bmp tif tiff pdf zip 7z rar tar gz tgz bz2 xz zst mp4 m4v mov webm mkv avi mp3 m4a wav ogg docx xlsx pptx odt ods odp rtf epub sqlite db bin dat".split(" ");

export const TEXT_MIME = "text/plain";
export const CAPTURE_MIME = "application/vnd.tcpdump.pcap";
export const UNKNOWN_MIME = "application/octet-stream";
/** Pictures and PDFs can be 25 MB (ASSET_LIMITS). */
export const OTHER_FILE_MAX = 10 * 1024 * 1024;
export const EVIDENCE_FILES = "pictures (PNG, JPEG, GIF, WebP) and PDFs up to 25 MB, and text files such as .txt, .html, .py and .har and network captures up to 10 MB";

/** What evidence with a file looks like to people. */
export type FileShape = "picture" | "pdf" | "text" | "capture" | "unknown";
export const fileShape = (mime: string): FileShape => (mime.startsWith("image/") ? "picture" : mime === "application/pdf" ? "pdf" : mime === TEXT_MIME ? "text" : mime === UNKNOWN_MIME ? "unknown" : "capture");

/** "proof.of.HTML" → "html" */
export const endingOf = (name: string): string => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";
/** Whether a file with this name can be evidence that isn't a picture or a PDF. Its content is looked at when it is stored. */
export const isOtherFile = (name: string): boolean => TEXT.includes(endingOf(name)) || CAPTURE.includes(endingOf(name));
/** One that can be read as text. */
export const isTextFile = (name: string): boolean => TEXT.includes(endingOf(name));
/** Whether a stored one may have this name: a capture stays a capture, and nothing becomes a program. */
export const mayBeCalled = (mime: string, name: string): boolean => (mime === TEXT_MIME ? TEXT : mime === CAPTURE_MIME ? CAPTURE : mime === UNKNOWN_MIME ? [...TEXT, ...CAPTURE, ...HARMLESS] : [endingOf(name)]).includes(endingOf(name));
/** What a file that Flawtrail knows nothing about is called: a program gets an ending that nothing opens, so that nobody starts it by accident. */
export const unknownName = (name: string): string => (mayBeCalled(UNKNOWN_MIME, name) ? name : `${name || "file"}.bin`);

/** What a file field takes. */
export const EVIDENCE_ACCEPT = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", ...[...TEXT, ...CAPTURE].map((e) => `.${e}`)].join(",");

/** Text has no control characters, apart from tabs, line ends and what a terminal colours its output with. */
const CONTROL = /[\0-\x06\x0e-\x1a\x1c-\x1f]/;
function isText(bytes: Uint8Array): boolean {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "";
  if (utf16) return !CONTROL.test(new TextDecoder(utf16).decode(bytes));
  return !bytes.some((b) => b < 7 || (b > 13 && b < 32 && b !== 27));
}

/** The type to keep a file under that isn't a picture or a PDF, or why it can't be evidence. */
export function otherFile(name: string, bytes: Uint8Array): { mime: string } | { why: string } {
  const ending = endingOf(name);
  const called = name.slice(-80);
  if (CAPTURE.includes(ending)) {
    const start = [...bytes.subarray(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join("");
    return CAPTURE_STARTS.includes(start) ? { mime: CAPTURE_MIME } : { why: `${called} isn't a network capture, although its name says so.` };
  }
  if (!TEXT.includes(ending)) return { why: `Evidence can be ${EVIDENCE_FILES}.` };
  return isText(bytes) ? { mime: TEXT_MIME } : { why: `${called} isn't a text file, although its name says so.` };
}

/** The ending for a stored file: a picture's by what it is, and otherwise the one it came with. */
export function storedEnding(mime: string, name: string): string {
  const shape = fileShape(mime);
  if (shape === "picture") return mime.split("/")[1]!.replace("svg+xml", "svg").replace("jpeg", "jpg");
  if (shape === "pdf") return "pdf";
  return mayBeCalled(mime, name) ? endingOf(name) : shape === "text" ? "txt" : shape === "capture" ? "pcap" : "bin";
}

export const fileSize = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : bytes < 1024 ** 4 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${(bytes / 1024 ** 4).toFixed(1)} TB`);
