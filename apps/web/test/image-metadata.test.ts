import { describe, expect, it } from "vitest";
import { withoutMetadata } from "../server/utils/image-metadata";

const SECRET = "Kari Hansen, 59.9139 N";
const u32 = (n: number, little = false) => {
  const b = Buffer.alloc(4);
  if (little) b.writeUInt32LE(n);
  else b.writeUInt32BE(n);
  return b;
};
const text = (s: string) => Buffer.from(s, "latin1");

describe("pictures that leave the organisation", () => {
  it("lose the notes in a PNG, and keep every pixel", () => {
    const chunk = (kind: string, data: Buffer) => Buffer.concat([u32(data.length), text(kind), data, u32(0)]);
    const head = Buffer.from("89504e470d0a1a0a", "hex");
    const [ihdr, idat, iend] = [chunk("IHDR", Buffer.alloc(13, 1)), chunk("IDAT", Buffer.alloc(40, 7)), chunk("IEND", Buffer.alloc(0))];
    const file = Buffer.concat([head, ihdr, chunk("tEXt", text(`Author\0${SECRET}`)), chunk("eXIf", text(SECRET)), idat, chunk("iTXt", text(SECRET)), iend]);
    expect(withoutMetadata(file)).toEqual(Buffer.concat([head, ihdr, idat, iend]));
  });

  const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
  const exif = (turned: number, little: boolean) => {
    const u16 = (n: number) => (little ? Buffer.from([n, 0]) : Buffer.from([0, n]));
    const tag = little ? Buffer.from([0x12, 0x01]) : Buffer.from([0x01, 0x12]);
    return Buffer.concat([text("Exif\0\0"), text(little ? "II" : "MM"), little ? Buffer.from([0x2a, 0]) : Buffer.from([0, 0x2a]), u32(8, little), u16(1), tag, u16(3), u32(1, little), u16(turned), u16(0), u32(0), text(SECRET)]);
  };
  const picture = Buffer.concat([segment(0xda, Buffer.alloc(6)), Buffer.alloc(60, 9), Buffer.from([0xff, 0xd9])]);
  const jpeg = (...s: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...s, picture]);

  it("lose where and by whom a JPEG was made, but stay the right way up", () => {
    const [jfif, icc, tables] = [segment(0xe0, text("JFIF\0")), segment(0xe2, text("ICC_PROFILE\0")), segment(0xdb, Buffer.alloc(65))];
    expect(withoutMetadata(jpeg(jfif, segment(0xe1, exif(1, false)), icc, segment(0xed, text(SECRET)), Buffer.from([0xff]), segment(0xfe, text(SECRET)), tables))).toEqual(jpeg(jfif, icc, tables));
    for (const little of [true, false]) {
      const out = withoutMetadata(jpeg(segment(0xe1, exif(6, little)), tables));
      expect(out.includes(SECRET)).toBe(false);
      // Read again, it still says which way up.
      expect(withoutMetadata(out)).toEqual(out);
      expect(out.length).toBe(jpeg(tables).length + 36);
      expect(out[2 + 4 + 6 + 8 + 2 + 9]).toBe(6);
    }
  });

  it("lose the notes in a WebP", () => {
    const chunk = (kind: string, data: Buffer) => Buffer.concat([text(kind), u32(data.length, true), data, Buffer.alloc(data.length % 2)]);
    const file = (...c: Buffer[]) => Buffer.concat([text("RIFF"), u32(4 + Buffer.concat(c).length, true), text("WEBP"), ...c]);
    const about = (flags: number) => chunk("VP8X", Buffer.from([flags, 0, 0, 0, 9, 0, 0, 9, 0, 0]));
    const vp8 = chunk("VP8 ", Buffer.alloc(31, 5));
    expect(withoutMetadata(file(about(0x1c), vp8, chunk("EXIF", text(SECRET)), chunk("XMP ", text(SECRET))))).toEqual(file(about(0x10), vp8));
  });

  it("lose what a drawing program wrote into an SVG", () => {
    const svg = `<?xml version="1.0"?><!-- ${SECRET} --><svg xmlns="http://www.w3.org/2000/svg" inkscape:export-filename="C:\\Users\\kari\\logo.png"><metadata id="m">${SECRET}</metadata><sodipodi:namedview pagecolor="#fff"/><path d="M0 0h1"/></svg>`;
    expect(withoutMetadata(Buffer.from(svg)).toString()).toBe('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>');
  });

  it("takes no time over a drawing made to be slow", () => {
    const started = performance.now();
    for (const part of ["<!--", "<metadata ", "<sodipodi:namedview "]) for (const end of ["", "<metadata/>"]) withoutMetadata(Buffer.from(`<svg>${part.repeat(1024 * 1024 / part.length)}${end}`));
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it("lose what comes after their end, or in a part nobody knows", () => {
    const chunk = (kind: string, data: Buffer) => Buffer.concat([u32(data.length), text(kind), data, u32(0)]);
    const whole = [Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.alloc(13, 1)), chunk("IDAT", Buffer.alloc(40, 7)), chunk("IEND", Buffer.alloc(0))];
    expect(withoutMetadata(Buffer.concat([...whole.slice(0, 2), chunk("prVt", text(SECRET)), ...whole.slice(2), text(SECRET)]))).toEqual(Buffer.concat(whole));

    // A photo with a second one behind it, and a list of both in front.
    const tables = segment(0xdb, Buffer.alloc(65));
    const scan = Buffer.concat([segment(0xda, Buffer.alloc(6)), Buffer.from([9, 0xff, 0, 9, 0xff, 0xd0, 9])]);
    const photo = (...notes: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), tables, ...notes, scan, ...notes, segment(0xc4, Buffer.alloc(20)), scan, Buffer.from([0xff, 0xd9])]);
    expect(withoutMetadata(Buffer.concat([photo(segment(0xe2, text(`MPF\0${SECRET}`)), segment(0xfe, text(SECRET))), jpeg(segment(0xe1, exif(6, true)))]))).toEqual(photo());
  });

  it("lose the notes in a GIF, and keep it moving", () => {
    const blocks = (...b: Buffer[]) => Buffer.concat([...b.map((x) => Buffer.concat([Buffer.from([x.length]), x])), Buffer.from([0])]);
    const extra = (label: number, ...b: Buffer[]) => Buffer.concat([Buffer.from([0x21, label]), blocks(...b)]);
    const head = Buffer.concat([text("GIF89a"), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), Buffer.alloc(6, 3)]);
    const repeat = extra(0xff, text("NETSCAPE2.0"), Buffer.from([1, 0, 0]));
    const frame = Buffer.concat([extra(0xf9, Buffer.from([0, 5, 0, 0])), Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80]), Buffer.alloc(6, 4), Buffer.from([2]), blocks(Buffer.from([0x3b, 0x21]))]);
    const end = Buffer.from([0x3b]);
    const file = Buffer.concat([head, repeat, extra(0xfe, text(SECRET)), frame, extra(0xff, text("XMP DataXMP"), text(SECRET)), frame, end, text(SECRET)]);
    expect(withoutMetadata(file)).toEqual(Buffer.concat([head, repeat, frame, frame, end]));
  });

  it("leave everything else alone", () => {
    for (const b of [Buffer.from("GIF89a..."), Buffer.from("wOF2...."), Buffer.alloc(0), Buffer.from([0xff, 0xd8, 0xff])]) expect(withoutMetadata(b)).toEqual(b);
  });
});
