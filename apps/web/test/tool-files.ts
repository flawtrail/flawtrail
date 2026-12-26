import { deflateSync, crc32, gzipSync } from "node:zlib";
import { PROJECT_ID, TEMPLATE_ID, ghostwriterReport, sysreptorProject, sysreptorTemplate } from "../../../packages/core/test/tool-exports";
import { zip } from "../server/utils/zip";

// The archives SysReptor and Ghostwriter would make of the examples, for the
// unit tests and the browser tests.

type Files = Record<string, string | Buffer | object>;
const bytes = (data: Files[string]) => (Buffer.isBuffer(data) ? data : Buffer.from(typeof data === "string" ? data : JSON.stringify(data)));

/** One tar header. `size` can say something else than there is. */
export function tarHeader(path: string, size: number, type = "0", prefix = ""): Buffer {
  const b = Buffer.alloc(512);
  b.write(path, 0, 100, "utf8");
  b.write("0000644\0", 100);
  b.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  b.write("00000000000\0", 136);
  b.write("        ", 148);
  b.write(type, 156);
  b.write("ustar\x0000", 257, "latin1");
  b.write(prefix, 345, 155, "utf8");
  b.write(`${b.reduce((sum, x) => sum + x, 0).toString(8).padStart(6, "0")}\0 `, 148);
  return b;
}
const padded = (data: Buffer) => Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
export const paxLine = (key: string, value: string) => {
  const rest = Buffer.byteLength(` ${key}=${value}\n`);
  let length = rest + String(rest).length;
  length = rest + String(length).length;
  return `${length} ${key}=${value}\n`;
};

/** A tar, with long and other than English names in a header of their own as Python writes them. */
export function tar(files: Files): Buffer {
  const parts: Buffer[] = [];
  for (const [path, value] of Object.entries(files)) {
    const data = bytes(value);
    if (Buffer.byteLength(path) > 100 || /[^\x20-\x7e]/.test(path)) {
      const about = Buffer.from(paxLine("path", path));
      parts.push(tarHeader("././@PaxHeader", about.length, "x"), padded(about));
    }
    parts.push(tarHeader(path, data.length), padded(data));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}
export const tarGz = (files: Files) => gzipSync(tar(files));
export const zipOf = (files: Files) => zip(Object.entries(files).map(([path, data]) => ({ path, data: bytes(data) })));

/** A picture in one colour, like a screenshot in size when it has to be. */
export function png(width = 640, height = 360, [r, g, b] = [46, 74, 98], noise = 0): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, i = 0; y < height; y++) {
    i++;
    for (let x = 0; x < width; x++) {
      const n = noise && (Math.imul(x * 7 + y * 13 + noise, 2654435761) >>> 24) & 63;
      const line = y % 24 < 10 && x > 24 && x < 24 + ((y * 37) % (width - 60)) && y > 24 ? 90 : 0;
      raw[i++] = Math.min(255, r! + n + line);
      raw[i++] = Math.min(255, g! + n + line);
      raw[i++] = Math.min(255, b! + n + line);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
export const PDF = Buffer.from("%PDF-1.7\n");

export const projectFiles = (json: object = sysreptorProject(), id = PROJECT_ID): Files => ({
  [`${id}.json`]: json,
  [`${id}-images/readings of b.png`]: png(),
  [`${id}-images/proof.png`]: png(640, 200, [30, 30, 36]),
  [`${id}-files/requests.pdf`]: PDF,
});
export const templateFiles = (json: object = sysreptorTemplate(), id = TEMPLATE_ID): Files => ({ [`${id}.json`]: json, [`${id}-images/scan.png`]: png(320, 200) });
/** A report's archive: its documents, the JSON, and evidence without the number of the report. */
export const reportFiles = (json: object = ghostwriterReport()): Files => ({
  "report.json": json,
  "report.docx": zipOf({ "word/document.xml": "<w:document/>" }),
  "report.xlsx": zipOf({ "xl/workbook.xml": "<workbook/>" }),
  "evidence/cracked.png": png(640, 240, [24, 24, 24]),
  "evidence/nmap.txt": "22/tcp open\n443/tcp open\n",
  "evidence/unused.png": png(10, 10),
});
