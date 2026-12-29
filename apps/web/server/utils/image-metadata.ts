// Pictures often say more than they show: where a photo was taken, who edited
// it, which computer a drawing was saved on. Before a picture leaves the
// organisation, all of that goes: only the parts that make the picture are
// kept, and nothing after its end. The picture itself stays byte for byte.

export function withoutMetadata(b: Buffer): Buffer {
  const start = b.subarray(0, 12).toString("latin1");
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return png(b);
  if (start.startsWith("\xff\xd8")) return jpeg(b);
  if (start.startsWith("GIF8")) return gif(b);
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return webp(b);
  const head = b.subarray(0, 512).toString("utf8").trimStart();
  return head.startsWith("<svg") || head.startsWith("<?xml") ? svg(b) : b;
}

/** The picture, its colours and size, and how it moves. */
const PNG_PARTS = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "bKGD", "hIST", "pHYs", "sPLT", "acTL", "fcTL", "fdAT"]);

function png(b: Buffer): Buffer {
  const keep = [b.subarray(0, 8)];
  for (let i = 8; i + 12 <= b.length; ) {
    const end = i + 12 + b.readUInt32BE(i);
    const kind = b.subarray(i + 4, i + 8).toString("latin1");
    if (PNG_PARTS.has(kind)) keep.push(b.subarray(i, end));
    if (kind === "IEND") break;
    i = end;
  }
  return Buffer.concat(keep);
}

function jpeg(b: Buffer): Buffer {
  const keep = [b.subarray(0, 2)];
  let shown = false;
  for (let i = 2; i + 2 <= b.length && b[i] === 0xff; ) {
    const marker = b[i + 1]!;
    // Segments may have padding between them.
    if (marker === 0xff) {
      i++;
      continue;
    }
    // The end. A phone may add a second picture or a film after it.
    if (marker === 0xd9) return Buffer.concat([...keep, b.subarray(i, i + 2)]);
    if (i + 4 > b.length) break;
    let end = i + 2 + b.readUInt16BE(i + 2);
    if (marker === 0xda) {
      // The picture itself, up to the next marker: FF 00 and the restarts D0–D7 are part of it.
      shown = true;
      while (end < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1]! >= 0xd0 && b[end + 1]! <= 0xd7))) end++;
    }
    const segment = b.subarray(i, end);
    // Kept: the format itself (APP0), the colour profile (in APP2) and how colours are stored (APP14).
    const profile = marker === 0xe2 && segment.subarray(4, 16).toString("latin1") === "ICC_PROFILE\0";
    if (marker <= 0xe0 || profile || marker === 0xee) keep.push(segment);
    else if (marker === 0xe1) {
      const turned = orientation(segment);
      if (turned > 1) keep.push(exif(turned));
    } else if (marker > 0xef && marker !== 0xfe) keep.push(segment);
    i = end;
  }
  // Cut short: what there is of the picture. Without one it is something else.
  return shown ? Buffer.concat(keep) : b;
}

function gif(b: Buffer): Buffer {
  const colours = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Past the blocks that start at `i`; an empty one ends them. */
  const blocksEnd = (i: number) => {
    while (i < b.length && b[i]) i += b[i]! + 1;
    return i + 1;
  };
  if (b.length < 13) return b;
  let i = 13 + colours(b[10]!);
  const keep = [b.subarray(0, i)];
  while (i < b.length) {
    const kind = b[i];
    if (kind === 0x3b) return Buffer.concat([...keep, b.subarray(i, i + 1)]);
    if (kind !== 0x21 && kind !== 0x2c) return b;
    const end = kind === 0x21 ? blocksEnd(i + 2) : blocksEnd(i + 11 + colours(b[i + 9] ?? 0));
    // How long each picture stays and how often the film repeats. Notes and what programs add go.
    const shown = kind === 0x2c || b[i + 1] === 0xf9 || (b[i + 1] === 0xff && /^(?:NETSCAPE2|ANIMEXTS1)\.0$/.test(b.subarray(i + 3, i + 14).toString("latin1")));
    if (shown) keep.push(b.subarray(i, end));
    i = end;
  }
  return Buffer.concat(keep);
}

/** Which way up a photo is: the one thing in its metadata that shows. */
function orientation(s: Buffer): number {
  if (s.subarray(4, 10).toString("latin1") !== "Exif\0\0" || s.length < 24) return 1;
  const t = s.subarray(10);
  const little = t.toString("latin1", 0, 2) === "II";
  const u16 = (o: number) => (o + 2 > t.length ? 0 : little ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const start = little ? t.readUInt32LE(4) : t.readUInt32BE(4);
  for (let n = 0; n < Math.min(u16(start), 200); n++) {
    const at = start + 2 + n * 12;
    if (u16(at) === 0x0112) return Math.min(8, u16(at + 8));
  }
  return 1;
}
const exif = (turned: number) => Buffer.concat([Buffer.from([0xff, 0xe1, 0, 34]), Buffer.from("Exif\0\0MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0", "latin1"), Buffer.from([turned, 0, 0, 0, 0, 0, 0])]);

function webp(b: Buffer): Buffer {
  const keep: Buffer[] = [];
  const last = Math.min(b.length, 8 + b.readUInt32LE(4));
  for (let i = 12; i + 8 <= last; ) {
    const size = b.readUInt32LE(i + 4);
    const end = Math.min(last, i + 8 + size + (size % 2));
    const kind = b.subarray(i, i + 4).toString("latin1");
    if (["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"].includes(kind)) {
      const chunk = Buffer.from(b.subarray(i, end));
      // Its list of what is inside mentions the notes too.
      if (kind === "VP8X") chunk[8]! &= ~0x0c;
      keep.push(chunk);
    }
    i = end;
  }
  const body = Buffer.concat(keep);
  const head = Buffer.from(b.subarray(0, 12));
  head.writeUInt32LE(body.length + 4, 4);
  return Buffer.concat([head, body]);
}

/** Takes these parts out. After the last `end` it doesn't look: a drawing full of starts without an end would take hours. */
function without(text: string, part: RegExp, end: RegExp): string {
  let last = 0;
  for (const m of text.matchAll(end)) last = m.index + m[0].length;
  return text.slice(0, last).replace(part, "") + text.slice(last);
}

function svg(b: Buffer): Buffer {
  let text = without(b.toString("utf8"), /<!--[\s\S]*?-->/g, /-->/g);
  text = without(text, /<metadata[\s>][\s\S]*?<\/metadata>/gi, /<\/metadata>/gi).replace(/<metadata\s*\/>/gi, "");
  text = without(text, /<sodipodi:namedview[\s>][\s\S]*?(?:<\/sodipodi:namedview>|\/>)/gi, /<\/sodipodi:namedview>|\/>/gi);
  return Buffer.from(text.replace(/\s(?:inkscape|sodipodi):[\w-]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, ""), "utf8");
}
