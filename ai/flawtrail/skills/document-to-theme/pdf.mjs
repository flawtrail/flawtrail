// Opens a PDF and says what is drawn on its pages: text, shapes and pictures,
// each with its place, size and colour. For read-pdf.mjs.
//
// Only what decides the look is read. Scripts, forms, links and attached files
// in the PDF are left alone, and there is a limit to everything.

import { crc32, deflateSync, inflateSync } from "node:zlib";
import { MB, Problem } from "./common.mjs";

const MAX = { objects: 500_000, values: 12_000_000, depth: 60, unpacked: 250 * MB, part: 60 * MB, pages: 60, steps: 6_000_000, forms: 12, letters: 70_000, pixels: 40_000_000, path: 200_000 };
const damaged = () => new Problem("This file is damaged, or it isn't a PDF.");
const tooMuch = () => new Problem("There is far more in this PDF than in a report. Save one with only a few of its pages.");

// ── What a PDF is written with ──
// A name is a string that starts with "/". Text is a Str, as its bytes.

class Str {
  constructor(bytes) {
    this.bytes = bytes;
  }
}
class Ref {
  constructor(id) {
    this.id = id;
  }
}
class Word {
  constructor(word) {
    this.word = word;
  }
}
class Stream {
  constructor(dict, from, to) {
    Object.assign(this, { dict, from, to });
  }
}
const END = new Word("");
const isDict = (v) => !!v && typeof v === "object" && Object.getPrototypeOf(v) === null;
const isName = (v) => typeof v === "string";

const PLAIN = /[^\0\t\n\f\r ()<>[\]{}/%]+/y;
const REF = /[\0\t\n\f\r ]{1,20}\d{1,5}[\0\t\n\f\r ]{1,20}R(?![^\0\t\n\f\r ()<>[\]{}/%])/y;
const ESCAPES = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

/** Reads values out of `s`, one at a time. All readers of a file share `count`, so that it can't go on for ever. */
function reader(s, at, count) {
  const match = (re) => {
    re.lastIndex = at;
    const found = re.exec(s)?.[0] ?? "";
    at += found.length;
    return found;
  };
  function skip() {
    for (; at < s.length; at++) {
      const c = s.charCodeAt(at);
      if (c === 37) while (at + 1 < s.length && s[at + 1] !== "\n" && s[at + 1] !== "\r") at++;
      else if (c !== 32 && c !== 10 && c !== 13 && c !== 9 && c !== 0 && c !== 12) return;
    }
  }
  function text() {
    const out = [];
    for (let open = 1, c; ; at++) {
      c = s[++at];
      if (c === undefined) break;
      if (c === "\\") {
        c = s[++at];
        const octal = /^[0-7]{1,3}/.exec(s.slice(at, at + 3))?.[0];
        if (octal) {
          out.push(String.fromCharCode(parseInt(octal, 8) & 255));
          at += octal.length - 1;
        } else if (c === "\r" && s[at + 1] === "\n") at++;
        else if (c !== "\n" && c !== "\r") out.push(ESCAPES[c] ?? c ?? "");
      } else {
        if (c === "(") open++;
        if (c === ")" && !--open) break;
        out.push(c);
      }
      at--;
    }
    at++;
    return new Str(out.join(""));
  }
  function value(depth = 0) {
    if (depth > MAX.depth) throw damaged();
    if (++count.values > MAX.values) throw tooMuch();
    skip();
    const c = s[at];
    if (c === undefined) return END;
    if (c === "/") {
      at++;
      return `/${match(PLAIN).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))}`;
    }
    if (c === "(") return text();
    if (c === "[") {
      at++;
      const list = [];
      for (let v; (v = value(depth + 1)) !== END && v.word !== "]"; ) if (!(v instanceof Word)) list.push(v);
      return list;
    }
    if (c === "<" && s[at + 1] === "<") {
      at += 2;
      const dict = Object.create(null);
      for (let k; (k = value(depth + 1)) !== END && k.word !== ">>"; ) {
        if (!isName(k)) continue;
        if (k === "/JS") count.scripts = true;
        const v = value(depth + 1);
        if (v.word === ">>" || v === END) break;
        if (!(v instanceof Word)) dict[k.slice(1)] = v;
      }
      return dict;
    }
    if (c === "<") {
      const end = s.indexOf(">", at);
      const hex = s.slice(at + 1, end < 0 ? s.length : end).replace(/[^0-9a-f]/gi, "");
      at = end < 0 ? s.length : end + 1;
      return new Str(Buffer.from(hex.length % 2 ? `${hex}0` : hex, "hex").toString("latin1"));
    }
    if (")]{}>".includes(c)) {
      const two = c === ">" && s[at + 1] === ">";
      at += two ? 2 : 1;
      return new Word(two ? ">>" : c);
    }
    const word = match(PLAIN);
    if (/^[-+.\d]/.test(word)) {
      const n = parseFloat(word.replace(/^[-+]+(?=[-+])/, ""));
      if (/^\d{1,10}$/.test(word) && match(REF)) return new Ref(n);
      return Number.isFinite(n) ? n : 0;
    }
    return word === "true" ? true : word === "false" ? false : new Word(word);
  }
  return { value, get at() { return at; }, set at(to) { at = to; } };
}

// ── The file ──

function openFile(bytes) {
  const s = bytes.toString("latin1");
  if (!s.slice(0, 1024).includes("%PDF-")) throw s.startsWith("PK") ? new Problem("This isn't a PDF. If it is a Word file, read it with read-word.mjs.") : damaged();
  const count = { values: 0 };
  let left = MAX.unpacked;
  const objects = new Map();
  const get = (v) => {
    for (let i = 0; v instanceof Ref; i++) {
      if (i > 20) return undefined;
      v = objects.get(v.id)?.value;
    }
    return v;
  };
  /** Follows names from a dictionary, and references on the way. */
  const at = (v, ...names) => names.reduce((o, name) => {
    const dict = o instanceof Stream ? o.dict : o;
    return isDict(dict) ? get(dict[name]) : undefined;
  }, get(v));

  /** What is in a stream. With `picture`, the kind of picture that is left when the rest is unpacked. */
  function unpack(stream, max = MAX.part) {
    let data = bytes.subarray(stream.from, stream.to);
    const list = (v) => (Array.isArray(v) ? v.map(get) : v === undefined ? [] : [v]);
    const filters = list(at(stream, "Filter") ?? at(stream, "F"));
    const parms = list(at(stream, "DecodeParms") ?? at(stream, "DP"));
    if (filters.length > 6) throw damaged();
    for (const [i, name] of filters.entries()) {
      const limit = Math.min(max, left);
      if (name === "/FlateDecode" || name === "/Fl") {
        try {
          // Not every program ends what it packed as it should.
          data = inflateSync(data, { maxOutputLength: Math.max(1, limit), finishFlush: 2 });
        } catch (e) {
          if (e.code === "ERR_BUFFER_TOO_LARGE") throw tooMuch();
          return { data: Buffer.alloc(0) };
        }
        data = predicted(data, (k) => at(parms[i], k));
      } else if (name === "/ASCII85Decode" || name === "/A85") data = ascii85(data);
      else if (name === "/ASCIIHexDecode" || name === "/AHx") data = Buffer.from(data.toString("latin1").split(">")[0].replace(/[^0-9a-f]/gi, ""), "hex");
      else return { data, kind: name.slice?.(1) };
      left -= data.length;
    }
    return { data };
  }
  const textOf = (stream) => (stream instanceof Stream ? unpack(stream).data.toString("latin1") : "");

  // Every object there is, in the order they are in the file: a later one with the same number is newer.
  const packs = [];
  let locked = false;
  const find = /(\d{1,10})[\0\t\n\f\r ]{1,20}\d{1,5}[\0\t\n\f\r ]{1,20}obj(?![a-z])|\btrailer\b/g;
  for (let m; (m = find.exec(s)); ) {
    const r = reader(s, find.lastIndex, count);
    let value = r.value();
    if (!m[1]) {
      locked ||= isDict(value) && "Encrypt" in value;
      continue;
    }
    if (objects.size > MAX.objects) throw tooMuch();
    let end = r.at;
    if (isDict(value)) {
      const start = /[\0\t\n\f\r ]*stream(?:\r\n|\n|\r)?/y;
      start.lastIndex = end;
      if (start.test(s)) {
        const from = start.lastIndex;
        const said = from + value.Length;
        end = Number.isInteger(value.Length) && value.Length >= 0 && /^\s{0,2}endstream/.test(s.slice(said, said + 11)) ? said : s.indexOf("endstream", from);
        if (end < 0) end = s.length;
        value = new Stream(value, from, end);
        if (value.dict.Type === "/ObjStm") packs.push([m.index, value]);
        if (value.dict.Type === "/XRef") locked ||= "Encrypt" in value.dict;
      }
    }
    objects.set(Number(m[1]), { value, since: m.index });
    find.lastIndex = Math.max(end, find.lastIndex);
  }
  if (locked) throw new Problem("This PDF is locked. Ask for one without a password and without limits on copying.");
  for (const [since, pack] of packs) {
    const text = textOf(pack);
    const list = reader(text, 0, count);
    const first = at(pack, "First");
    const places = Array.from({ length: Math.min(at(pack, "N") || 0, MAX.objects) }, () => [list.value(), list.value()]);
    for (const [id, offset] of places) {
      if (typeof id !== "number" || typeof offset !== "number" || !(first >= 0)) break;
      if (!(objects.get(id)?.since > since)) objects.set(id, { value: reader(text, first + offset, count).value(), since });
    }
  }
  return { get, at, unpack, textOf, objects, count, read: (text) => reader(text, 0, count) };
}

/** Undoes what makes rows of numbers pack better. */
function predicted(data, parm) {
  const how = parm("Predictor") ?? 1;
  if (how < 2) return data;
  const step = Math.max(1, ((parm("Colors") ?? 1) * (parm("BitsPerComponent") ?? 8)) >> 3);
  const row = Math.ceil(((parm("Colors") ?? 1) * (parm("BitsPerComponent") ?? 8) * (parm("Columns") ?? 1)) / 8);
  if (!(row > 0)) return data;
  if (how === 2) {
    const out = Buffer.from(data);
    for (let i = 0; i < out.length; i++) if (i % row >= step) out[i] += out[i - step];
    return out;
  }
  const rows = Math.ceil(data.length / (row + 1));
  const out = Buffer.alloc(rows * row);
  for (let y = 0; y < rows; y++) {
    const kind = data[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const i = y * row + x;
      const left = x >= step ? out[i - step] : 0;
      const up = y ? out[i - row] : 0;
      const corner = y && x >= step ? out[i - row - step] : 0;
      let guess = 0;
      if (kind === 1) guess = left;
      else if (kind === 2) guess = up;
      else if (kind === 3) guess = (left + up) >> 1;
      else if (kind === 4) {
        const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      out[i] = (data[y * (row + 1) + 1 + x] ?? 0) + guess;
    }
  }
  return out;
}

function ascii85(data) {
  const out = [];
  let group = [];
  const flush = (n) => {
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84);
    for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255);
    group = [];
  };
  for (const c of data) {
    if (c === 126) break;
    if (c === 122 && !group.length) out.push(0, 0, 0, 0);
    else if (c >= 33 && c <= 117 && group.push(c - 33) === 5) flush(4);
  }
  if (group.length > 1) flush(group.length - 1);
  return Buffer.from(out);
}

// ── Colours ──

const hex = (rgb) => rgb && `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c || 0)) * 255).toString(16).padStart(2, "0")).join("")}`;
const GRAY = { n: 1, to: ([g]) => [g, g, g] };
const RGB = { n: 3, to: (c) => c.slice(0, 3) };
/** What the inks look like on paper, alone and over each other, by whether there is cyan, magenta and yellow. */
const INKS = [[0, 0, 0, 255, 255, 255], [1, 0, 0, 0, 174, 239], [0, 1, 0, 236, 0, 140], [0, 0, 1, 255, 242, 0], [0, 1, 1, 237, 28, 36], [1, 0, 1, 0, 166, 81], [1, 1, 0, 46, 49, 146], [1, 1, 1, 54, 54, 57]];
const BLACK = [35, 31, 32];
const CMYK = { n: 4, print: true, to: ([c, m, y, k]) => [0, 1, 2].map((i) => INKS.reduce((sum, [a, b, d, ...rgb]) => sum + (a ? c : 1 - c) * (b ? m : 1 - m) * (d ? y : 1 - y) * rgb[i], 0) / 255).map((v, i) => v * (1 - k + (k * BLACK[i]) / 255)) };
const PATTERN = { n: 0, to: () => null };

function lab(white, [l, a, b]) {
  const m = (l + 16) / 116;
  const g = (t) => (t >= 6 / 29 ? t ** 3 : (108 / 841) * (t - 4 / 29));
  const [x, y, z] = [white[0] * g(m + a / 500), white[1] * g(m), white[2] * g(m - b / 200)];
  // From the light that print is looked at in to that of a screen.
  return [3.1339 * x - 1.6169 * y - 0.4906 * z, -0.9788 * x + 1.9161 * y + 0.0335 * z, 0.0719 * x - 0.229 * y + 1.4052 * z].map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
}

function colours({ get, at, unpack }) {
  /** A function of one number: how a colour goes over in another, or a spot colour in one for the screen. */
  function answer(fn, x, depth = 0) {
    fn = get(fn);
    if (depth > 5) return undefined;
    if (Array.isArray(fn)) return fn.slice(0, 8).map((f) => answer(f, x, depth + 1)?.[0]);
    const numbers = (key) => (at(fn, key) ?? []).map?.(get);
    const kind = at(fn, "FunctionType");
    if (kind === 2) {
      const [a, b] = [numbers("C0"), numbers("C1")];
      const [from, to] = [a?.length ? a : [0], b?.length ? b : [1]];
      return from.map((c, i) => c + x ** (at(fn, "N") ?? 1) * (to[i] - c));
    }
    if (kind === 3) {
      const [parts, bounds, encode, domain] = ["Functions", "Bounds", "Encode", "Domain"].map(numbers);
      if (!parts?.length) return undefined;
      const i = Math.min(parts.length - 1, bounds.filter((b) => x >= b).length);
      const [low, high] = [i ? bounds[i - 1] : (domain?.[0] ?? 0), bounds[i] ?? domain?.[1] ?? 1];
      const [e0, e1] = [encode?.[2 * i] ?? 0, encode?.[2 * i + 1] ?? 1];
      return answer(parts[i], high > low ? e0 + ((x - low) / (high - low)) * (e1 - e0) : e0, depth + 1);
    }
    if (kind === 0 && fn instanceof Stream && at(fn, "BitsPerSample") === 8 && numbers("Size")?.length === 1) {
      const [size] = numbers("Size");
      const range = numbers("Range") ?? [];
      const n = range.length / 2;
      const { data } = unpack(fn);
      const from = Math.round(x * (size - 1)) * n;
      return Array.from({ length: n }, (_, i) => range[2 * i] + ((data[from + i] ?? 0) / 255) * (range[2 * i + 1] - range[2 * i]));
    }
    return undefined;
  }
  const known = new Map();
  function space(v, named, depth = 0) {
    v = get(v);
    if (depth > 6) return GRAY;
    if (isName(v)) {
      const plain = { "/DeviceGray": GRAY, "/G": GRAY, "/CalGray": GRAY, "/DeviceRGB": RGB, "/RGB": RGB, "/CalRGB": RGB, "/DeviceCMYK": CMYK, "/CMYK": CMYK, "/Pattern": PATTERN }[v];
      const own = at(named, v.slice(1));
      return plain ?? (own === undefined || own === v ? GRAY : space(own, named, depth + 1));
    }
    if (!Array.isArray(v)) return GRAY;
    if (known.has(v)) return known.get(v);
    const [kind, a, b, c] = v.map(get);
    let is = GRAY;
    if (kind === "/ICCBased") is = { 1: GRAY, 3: RGB, 4: CMYK }[at(a, "N")] ?? GRAY;
    else if (kind === "/Lab") {
      const white = (at(a, "WhitePoint") ?? [0.9642, 1, 0.8249]).map(get);
      is = { n: 3, lab: true, to: (x) => lab(white, x) };
    } else if (kind === "/Indexed" || kind === "/I") {
      const base = space(a, named, depth + 1);
      const table = c instanceof Stream ? unpack(c, MB).data : Buffer.from(c instanceof Str ? c.bytes : "", "latin1");
      is = { n: 1, indexed: true, print: base.print, to: ([i]) => base.to(Array.from({ length: base.n }, (_, k) => (table[Math.round(i) * base.n + k] ?? 0) / 255)) };
    } else if (kind === "/Separation" || kind === "/DeviceN") {
      const base = space(b, named, depth + 1);
      const n = kind === "/DeviceN" ? (Array.isArray(a) ? a.length : 1) : 1;
      is = { n, print: true, to: (x) => { const y = n === 1 ? answer(c, x[0]) : undefined; return y && base.to(y); } };
    } else if (isName(kind)) is = space(kind, named, depth + 1);
    known.set(v, is);
    return is;
  }
  /** The colours at both ends of a gradient, and halfway if that is another one. */
  function gradient(shading, named) {
    const s = space(at(shading, "ColorSpace"), named);
    const domain = (at(shading, "Domain") ?? [0, 1]).map?.(get) ?? [0, 1];
    const ends = [domain[0], (domain[0] + domain.at(-1)) / 2, domain.at(-1)].map((x) => answer(at(shading, "Function"), x)).map((c) => c?.every(Number.isFinite) && hex(s.to(c)));
    return ends.every(Boolean) ? ends.filter((c, i) => c !== ends[i - 1]) : undefined;
  }
  return { space, gradient };
}

// ── Fonts ──

const WEIGHTS = [[/thin|hairline/i, 100], [/(?:extra|ultra)-?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi-?bold|demi/i, 600], [/(?:extra|ultra)-?bold/i, 800], [/bold/i, 700], [/black|heavy/i, 900]];
const STYLE = /(?<=[a-z\d ])(?:[ -]?(?:Thin|Hairline|(?:Extra|Ultra|Semi|Demi)[ -]?(?:Light|Bold|light|bold)|Light|Regular|Roman|Medium|Bold|Black|Heavy|Italic|Oblique))+$/;
const LETTERS = { space: " ", period: ".", comma: ",", colon: ":", semicolon: ";", hyphen: "-", endash: "–", emdash: "—", bullet: "•", ampersand: "&", slash: "/", parenleft: "(", parenright: ")", quoteright: "’", quoteleft: "‘", quotedblleft: "“", quotedblright: "”", quotesingle: "'", at: "@", percent: "%", plus: "+", equal: "=", underscore: "_", numbersign: "#", exclam: "!", question: "?", copyright: "©", fi: "fi", fl: "fl", ff: "ff", ffi: "ffi", zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const latin = new TextDecoder("windows-1252");

/** "ABCDEF+SourceSans3-SemiboldIt" is Source Sans 3, semi-bold and italic. */
function fontName(base, about) {
  const raw = String(base ?? "").replace(/^\/?(?:[A-Z]{6}\+)?/, "").replace(/[^\w ,+-]/g, "").slice(0, 60);
  const [family, ...rest] = raw.split(/[-,]/);
  const style = rest.join(" ") || STYLE.exec(family)?.[0] || "";
  const bare = family.replace(/(?:PS)?MT$|PS$/, "").replace(STYLE, "");
  const said = about("FontWeight");
  // Not every PDF has the family as people write it. Then the capitals say where its words begin.
  const written = about("FontFamily") instanceof Str ? about("FontFamily").bytes.replace(/[^\w .&-]/g, "").replace(STYLE, "").slice(0, 60) : "";
  return {
    name: written || bare.replace(/([a-z])([A-Z\d])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").trim(),
    weight: WEIGHTS.find(([is]) => is.test(style))?.[1] ?? (said >= 100 && said <= 900 ? said : about("Flags") & 0x40000 ? 700 : 400),
    italic: /ital|obli|(?:^|\W|[a-z])It$/i.test(style) || (!style && Math.abs(about("ItalicAngle") ?? 0) > 3),
  };
}

function fonts({ get, at, textOf, read }) {
  const known = new Map();
  /** What each number in the text stands for. */
  function letters(stream) {
    const map = new Map();
    const code = (v) => (v instanceof Str ? [...v.bytes].reduce((n, c) => n * 256 + c.charCodeAt(0), 0) : NaN);
    const said = (v, more = 0) => {
      if (!(v instanceof Str)) return "";
      const b = Buffer.from(v.bytes, "latin1");
      if (b.length < 2) return String.fromCharCode((b[0] ?? 0) + more);
      b.writeUInt16BE((b.readUInt16BE(b.length - 2) + more) & 0xffff, b.length - 2);
      return b.subarray(0, b.length & ~1).swap16().toString("utf16le").slice(0, 8);
    };
    const r = read(textOf(stream));
    let list = [];
    for (let v; (v = r.value()) !== END; ) {
      if (!(v instanceof Word)) list.push(v);
      else {
        if (v.word === "endbfchar") for (let i = 0; i + 1 < list.length; i += 2) map.set(code(list[i]), said(list[i + 1]));
        if (v.word === "endbfrange")
          for (let i = 0; i + 2 < list.length; i += 3) {
            const [a, b] = [code(list[i]), code(list[i + 1])];
            for (let c = a; c <= b && map.size < MAX.letters && c - a < 65_536; c++) map.set(c, Array.isArray(list[i + 2]) ? said(list[i + 2][c - a]) : said(list[i + 2], c - a));
          }
        list = [];
      }
      if (map.size >= MAX.letters) break;
    }
    return map;
  }
  return function fontOf(v) {
    const font = get(v);
    if (!isDict(font)) return undefined;
    if (known.has(font)) return known.get(font);
    const wide = at(font, "Subtype") === "/Type0";
    const from = wide ? get(at(font, "DescendantFonts")?.[0]) : font;
    const about = at(from, "FontDescriptor");
    const map = letters(at(font, "ToUnicode"));
    const differ = new Map();
    let next = 0;
    for (const d of (at(font, "Encoding", "Differences") ?? []).map?.(get) ?? []) {
      if (typeof d === "number") next = d;
      else if (isName(d)) differ.set(next++, LETTERS[d.slice(1)] ?? (d.length === 2 ? d[1] : /^\/uni[0-9A-F]{4}$/.test(d) ? String.fromCharCode(parseInt(d.slice(4), 16)) : ""));
    }
    const widths = new Map();
    const usual = wide ? (at(from, "DW") ?? 1000) : (at(about, "MissingWidth") ?? 500);
    if (wide) {
      const w = (at(from, "W") ?? []).map?.(get) ?? [];
      for (let i = 0; i < w.length; ) {
        if (Array.isArray(w[i + 1])) {
          w[i + 1].forEach((x, k) => widths.set(w[i] + k, get(x)));
          i += 2;
        } else {
          for (let c = w[i]; c <= w[i + 1] && widths.size < MAX.letters; c++) widths.set(c, w[i + 2]);
          i += 3;
        }
      }
    } else (at(font, "Widths") ?? []).forEach?.((x, i) => widths.set((at(font, "FirstChar") ?? 0) + i, get(x)));
    const drawn = at(font, "Subtype") === "/Type3";
    const scale = drawn ? Math.abs(get(at(font, "FontMatrix")?.[0]) || 0.001) : 0.001;
    const base = at(from, "BaseFont") ?? at(font, "BaseFont") ?? at(about, "FontName");
    const is = {
      ...fontName(base, (key) => at(about, key)),
      inside: ["FontFile", "FontFile2", "FontFile3"].some((k) => at(about, k)),
      /** The letters in a piece of text, each with its width in times the size. */
      *read(str) {
        for (let i = 0; i < str.length; i += wide ? 2 : 1) {
          const c = wide ? str.charCodeAt(i) * 256 + (str.charCodeAt(i + 1) || 0) : str.charCodeAt(i);
          const width = widths.get(c);
          yield { letter: map.get(c) ?? differ.get(c) ?? (wide || drawn ? "" : latin.decode(Uint8Array.of(c))), width: (Number.isFinite(width) ? width : usual) * scale, space: !wide && c === 32 };
        }
      },
    };
    known.set(font, is);
    return is;
  };
}

// ── Pictures ──

function png(width, height, channels, rows) {
  const chunk = (type, data) => {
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
  head.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

function pictures(file, space) {
  const { at, get, unpack } = file;
  /** The numbers of a picture, one byte each. */
  function samples(image, n, whole) {
    const [width, height, bits] = [at(image, "Width"), at(image, "Height"), at(image, "ImageMask") === true ? 1 : (at(image, "BitsPerComponent") ?? 8)];
    if (!(width > 0 && height > 0) || width * height > MAX.pixels || ![1, 2, 4, 8, 16].includes(bits)) return null;
    const { data, kind } = unpack(image, MAX.unpacked);
    if (kind) return { kind, data, width, height };
    const row = Math.ceil((width * n * bits) / 8);
    const out = new Uint8Array(width * height * n);
    const top = 2 ** Math.min(bits, 8) - 1;
    for (let y = 0, i = 0; y < height; y++)
      for (let x = 0; x < width * n; x++, i++) {
        const at = y * row + ((x * bits) >> 3);
        const v = bits >= 8 ? data[bits === 16 ? y * row + x * 2 : at] : (data[at] >> (8 - bits - ((x * bits) & 7))) & top;
        out[i] = whole ? v : (v * 255) / top;
      }
    return { out, width, height };
  }
  /** A picture as a file that can be used, or why not. Nothing, when there is nothing to see in it. */
  return function save(image, colour) {
    const mask = at(image, "ImageMask") === true;
    const s = mask ? GRAY : space(at(image, "ColorSpace"), undefined);
    const got = samples(image, mask ? 1 : s.n, s.indexed);
    if (!got) return { note: "Not saved: it is too large, or of a kind that isn't known." };
    const { width, height } = got;
    const see = at(image, "SMask") ?? at(image, "Mask");
    if ((got.kind === "DCTDecode" || got.kind === "DCT") && got.data[0] === 0xff && got.data[1] === 0xd8) return { ext: "jpg", width, height, bytes: Buffer.from(got.data), note: s.n === 4 ? "Its colours are for print, so a browser may show them wrong. Ask for the original." : see instanceof Stream ? "Part of it is see-through in the PDF, and isn't here. Ask for the original." : undefined };
    if (got.kind) return { width, height, note: "Not saved: it is packed in a way that a browser can't show. Ask for the original." };
    const through = see instanceof Stream ? samples(see, 1) : null;
    if (through?.out && !through.kind && through.out.every((a) => a < 3)) return undefined;
    const alpha = mask || (through?.out && !through.kind) ? 4 : 3;
    // Most pictures have the same few colours again and again.
    const seen = new Map();
    const flipped = (at(image, "Decode") ?? []).map?.(get)[0] === 1;
    const rows = Buffer.alloc(height * (1 + width * alpha));
    for (let y = 0, o = 0; y < height; y++) {
      o++;
      for (let x = 0; x < width; x++, o += alpha) {
        const i = y * width + x;
        if (mask) {
          rows.set(colour ?? [0, 0, 0], o);
          rows[o + 3] = (got.out[i] > 127) === flipped ? 255 : 0;
          continue;
        }
        let key = 0;
        for (let k = 0; k < s.n; k++) key = key * 256 + got.out[i * s.n + k];
        let rgb = seen.get(key);
        if (!rgb) {
          const c = Array.from({ length: s.n }, (_, k) => got.out[i * s.n + k] / (s.indexed ? 1 : 255)).map((v) => (flipped && !s.indexed ? 1 - v : v));
          rgb = (s.to(s.lab ? [c[0] * 100, c[1] * 255 - 128, c[2] * 255 - 128] : c) ?? [0, 0, 0]).map((v) => Math.round(Math.min(1, Math.max(0, v || 0)) * 255));
          if (seen.size < 100_000) seen.set(key, rgb);
        }
        rows[o] = rgb[0];
        rows[o + 1] = rgb[1];
        rows[o + 2] = rgb[2];
        if (alpha === 4) rows[o + 3] = through.out[Math.floor((y * through.height) / height) * through.width + Math.floor((x * through.width) / width)];
      }
    }
    return { ext: "png", width, height, bytes: png(width, height, alpha, rows) };
  };
}

// ── The pages ──

/** First `a`, then `b`. */
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const put = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const around = (points) => {
  let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [a, b] of points) {
    x = Math.min(x, a);
    y = Math.min(y, b);
    right = Math.max(right, a);
    bottom = Math.max(bottom, b);
  }
  return { x, y, right, bottom };
};
/** The one in the middle. */
export const usual = (list) => [...list].sort((a, b) => a - b)[(list.length - 1) >> 1];
const overlap = (a, b) => ({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
const corners = (m, [a, b, c, d]) => around([put(m, a, b), put(m, c, b), put(m, a, d), put(m, c, d)]);

/**
 * Every page as { width, height, texts, shapes, images }, in points from its top left corner.
 * `save` makes a file of one of the images.
 */
export function openPdf(bytes) {
  const file = openFile(bytes);
  const { get, at, textOf, read, objects } = file;
  const { space, gradient } = colours(file);
  const fontOf = fonts(file);
  let steps = 0;
  let print = false;

  function draw(page, resources, base, width, height) {
    const out = { width, height, texts: [], shapes: [], images: [] };
    const paper = { x: 0, y: 0, right: width, bottom: height };
    const marks = [];

    function content(text, res, start, depth) {
      const r = read(text);
      let g = { ...start, clip: start.clip };
      const saved = [];
      let args = [];
      let [tm, line] = [[1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]];
      // The path so far: its lines, each a list of points, and how to draw them.
      let [path, here, clipNext] = [[], null, false];
      const num = (i) => (typeof args[i] === "number" ? args[i] : 0);
      const to = (x, y) => put(g.ctm, x, y);
      const add = (points, d) => {
        if (!here) path.push((here = { points: [], d: [], curved: false }));
        here.points.push(...points);
        if (here.d.length < MAX.path) here.d.push(d);
      };
      const f = (p) => p.map((n) => Number(n.toFixed(2))).join(" ");
      const paint = (how) => {
        const drawn = path.filter((p) => p.points.length > 1);
        const box = around(drawn.flatMap((p) => p.points));
        const shape = (parts) => {
          const whole = around(parts.flatMap((p) => p.points));
          const seen = overlap(whole, g.clip);
          const square = parts.length === 1 && !parts[0].curved && parts[0].points.length >= 4 && parts[0].points.length <= 6 && parts[0].points.every(([x, y]) => (Math.abs(x - whole.x) < 0.1 || Math.abs(x - whole.right) < 0.1) && (Math.abs(y - whole.y) < 0.1 || Math.abs(y - whole.bottom) < 0.1));
          const straight = parts.length === 1 && parts[0].points.length === 2;
          const stroke = how.stroke && g.stroke.hex ? { stroke: g.stroke.hex, lineWidth: Math.max(0.1, g.lineWidth * Math.sqrt(Math.abs(g.ctm[0] * g.ctm[3] - g.ctm[1] * g.ctm[2]))), dashed: g.dashed || undefined } : {};
          const fill = how.fill && !straight ? { fill: g.fill.hex, gradient: g.fill.gradient, opacity: g.alpha < 1 ? g.alpha : undefined } : {};
          if (seen.right < seen.x || seen.bottom < seen.y || (!fill.fill && !fill.gradient && !stroke.stroke)) return;
          out.shapes.push({ ...seen, ...fill, ...stroke, square, straight, evenOdd: how.evenOdd, d: square || straight ? undefined : parts.map((p) => p.d.join("")).join(""), mark: marks.findLast(Boolean) });
        };
        // Boxes that are painted at once, such as all cells of a table, are boxes of their own.
        if (drawn.length > 1 && drawn.length < 2000 && drawn.every((p) => !p.curved && p.points.length <= 6)) for (const p of drawn) shape([p]);
        else if (drawn.length) shape(drawn);
        if (clipNext && drawn.length) g.clip = overlap(g.clip, box);
        [path, here, clipNext] = [[], null, false];
      };
      const colour = (which) => {
        const s = g[`${which}Space`];
        if (s === PATTERN) {
          const p = isName(args.at(-1)) ? at(res, "Pattern", args.at(-1).slice(1)) : undefined;
          const ends = p && gradient(at(p, "Shading"), at(res, "ColorSpace"));
          g[which] = { hex: undefined, gradient: ends };
          return;
        }
        const c = args.filter((x) => typeof x === "number");
        g[which] = { hex: hex(s.to(c)) || undefined };
        if (s.print) print = true;
      };
      const plain = (which, s) => {
        g[`${which}Space`] = s;
        colour(which);
      };
      const write = (list) => {
        const font = g.font;
        if (!font) return;
        const from = mul([g.size * g.stretch, 0, 0, g.size, 0, g.rise], mul(tm, g.ctm));
        const text = [];
        const gaps = [];
        let x = 0;
        let last = 0;
        for (const piece of list) {
          if (typeof piece === "number") {
            x -= piece / 1000;
            if (text.length) gaps[text.length] = (gaps[text.length] ?? 0) - piece / 1000;
          } else if (piece instanceof Str)
            for (const { letter, width: w, space: isSpace } of font.read(piece.bytes)) {
              if (++steps > MAX.steps) throw tooMuch();
              text.push(letter);
              x += w + (g.size ? (g.letterSpacing + (isSpace ? g.wordSpacing : 0)) / g.size : 0);
              if (letter !== " ") last = x;
            }
        }
        // Letters that all stand a little apart are spaced. A gap that is much wider is a space.
        const apart = text.length > 4 ? usual(text.slice(1).map((_, i) => gaps[i + 1] ?? 0)) : 0;
        const said = text.map((letter, i) => (gaps[i] > apart + 0.18 ? ` ${letter}` : letter)).join("");
        const [ax, ay] = put(from, 0, 0);
        const [bx, by] = put(from, last, 0);
        const size = Math.hypot(from[2], from[3]);
        tm = mul([1, 0, 0, 1, x * g.size * g.stretch, 0], tm);
        // 3 and 7 draw nothing: text over a scanned page, for searching.
        if (g.mode === 3 || g.mode === 7 || !(size > 0.5) || ay < g.clip.y - 1 || ay - size > g.clip.bottom || ax > g.clip.right || bx < g.clip.x) return void (g.mode === 3 && (out.hidden = true));
        const mark = marks.findLast(Boolean);
        out.texts.push({ x: ax, y: ay, right: bx, end: by, size, font, color: g.fill.hex ?? g.fill.gradient?.[0] ?? (g.mode === 1 ? g.stroke.hex : undefined), letterSpacing: apart + (g.size ? g.letterSpacing / g.size : 0), text: said, mark });
      };
      const next = (x, y) => (tm = line = mul([1, 0, 0, 1, x, y], line));

      const DO = {
        q: () => saved.length < 1000 && saved.push({ ...g }),
        Q: () => (g = saved.pop() ?? g),
        cm: () => (g.ctm = mul(args.slice(0, 6).map((_, i) => num(i)), g.ctm)),
        w: () => (g.lineWidth = num(0)),
        d: () => (g.dashed = Array.isArray(args[0]) && args[0].some((x) => x > 0)),
        gs: () => {
          const s = at(res, "ExtGState", String(args[0]).slice(1));
          g.alpha = at(s, "ca") ?? g.alpha;
          g.lineWidth = at(s, "LW") ?? g.lineWidth;
        },
        g: () => plain("fill", GRAY), rg: () => plain("fill", RGB), k: () => plain("fill", CMYK),
        G: () => plain("stroke", GRAY), RG: () => plain("stroke", RGB), K: () => plain("stroke", CMYK),
        cs: () => { g.fillSpace = space(args[0], at(res, "ColorSpace")); g.fill = { hex: "#000000" }; },
        CS: () => { g.strokeSpace = space(args[0], at(res, "ColorSpace")); g.stroke = { hex: "#000000" }; },
        sc: () => colour("fill"), scn: () => colour("fill"), SC: () => colour("stroke"), SCN: () => colour("stroke"),
        m: () => { here = null; const p = to(num(0), num(1)); add([p], `M${f(p)}`); },
        l: () => { const p = to(num(0), num(1)); add([p], `L${f(p)}`); },
        c: () => { const p = [to(num(0), num(1)), to(num(2), num(3)), to(num(4), num(5))]; add(p, `C${f(p.flat())}`); here.curved = true; },
        v: () => { const p = [here?.points.at(-1) ?? to(num(0), num(1)), to(num(0), num(1)), to(num(2), num(3))]; add(p, `C${f(p.flat())}`); here.curved = true; },
        y: () => { const p = [to(num(0), num(1)), to(num(2), num(3)), to(num(2), num(3))]; add(p, `C${f(p.flat())}`); here.curved = true; },
        h: () => { here?.d.push("Z"); },
        re: () => {
          const [x, y, w, h] = [num(0), num(1), num(2), num(3)];
          here = null;
          const p = [to(x, y), to(x + w, y), to(x + w, y + h), to(x, y + h)];
          add(p, `M${f(p[0])}L${f(p[1])}L${f(p[2])}L${f(p[3])}Z`);
          here = null;
        },
        W: () => (clipNext = true), "W*": () => (clipNext = true),
        n: () => paint({}), S: () => paint({ stroke: true }), s: () => paint({ stroke: true }),
        f: () => paint({ fill: true }), F: () => paint({ fill: true }), "f*": () => paint({ fill: true, evenOdd: true }),
        B: () => paint({ fill: true, stroke: true }), b: () => paint({ fill: true, stroke: true }), "B*": () => paint({ fill: true, stroke: true, evenOdd: true }), "b*": () => paint({ fill: true, stroke: true, evenOdd: true }),
        sh: () => {
          const ends = gradient(at(res, "Shading", String(args[0]).slice(1)), at(res, "ColorSpace"));
          if (ends) out.shapes.push({ ...g.clip, gradient: ends, square: true });
        },
        BT: () => (tm = line = [1, 0, 0, 1, 0, 0]),
        Tf: () => { g.font = fontOf(at(res, "Font", String(args[0]).slice(1))); g.size = num(1); },
        Tc: () => (g.letterSpacing = num(0)), Tw: () => (g.wordSpacing = num(0)), Tz: () => (g.stretch = num(0) / 100), TL: () => (g.leading = num(0)), Ts: () => (g.rise = num(0)), Tr: () => (g.mode = num(0)),
        Td: () => next(num(0), num(1)), TD: () => { g.leading = -num(1); next(num(0), num(1)); },
        Tm: () => (tm = line = [0, 1, 2, 3, 4, 5].map(num)), "T*": () => next(0, -g.leading),
        Tj: () => write([args[0]]), TJ: () => write(Array.isArray(args[0]) ? args[0] : []),
        "'": () => { next(0, -g.leading); write([args[0]]); },
        '"': () => { g.wordSpacing = num(0); g.letterSpacing = num(1); next(0, -g.leading); write([args[2]]); },
        BDC: () => {
          const about = isName(args[1]) ? at(res, "Properties", args[1].slice(1)) : args[1];
          marks.push(args[0] === "/Artifact" ? (at(about, "Subtype") ?? "/Artifact") : /^\/(?:H\d?|P|TH|TD|TOCI?|LBody|Title)$/.test(args[0]) ? args[0] : null);
        },
        BMC: () => marks.push(args[0] === "/Artifact" ? "/Artifact" : null),
        EMC: () => marks.pop(),
        Do: () => {
          const x = at(res, "XObject", String(args[0]).slice(1));
          if (!(x instanceof Stream)) return;
          const kind = at(x, "Subtype");
          if (kind === "/Image") {
            const box = overlap(corners(g.ctm, [0, 0, 1, 1]), g.clip);
            if (box.right > box.x && box.bottom > box.y) out.images.push({ ...box, image: x, colour: g.fill.hex, mark: marks.findLast(Boolean) });
          } else if (kind === "/Form" && depth < MAX.forms) {
            const m = at(x, "Matrix")?.map?.(get);
            const ctm = m?.length === 6 && m.every(Number.isFinite) ? mul(m, g.ctm) : g.ctm;
            const box = at(x, "BBox")?.map?.(get);
            const open = marks.length;
            content(textOf(x), at(x, "Resources") ?? res, { ...g, ctm, clip: box?.length === 4 ? overlap(g.clip, corners(ctm, box)) : g.clip }, depth + 1);
            marks.length = Math.min(marks.length, open);
          }
        },
        ID: () => {
          // A small picture written into the page itself.
          const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
          end.lastIndex = r.at;
          r.at = end.exec(text) ? end.lastIndex : text.length;
        },
      };
      for (let v; (v = r.value()) !== END; ) {
        if (++steps > MAX.steps) throw tooMuch();
        if (!(v instanceof Word)) {
          if (args.length < 64) args.push(v);
          continue;
        }
        if (Object.hasOwn(DO, v.word)) DO[v.word]();
        args = [];
      }
    }

    const parts = [at(page, "Contents")].flat().map(get);
    const black = { hex: "#000000" };
    const start = { ctm: base, clip: paper, fill: black, stroke: black, fillSpace: GRAY, strokeSpace: GRAY, alpha: 1, lineWidth: 1, size: 1, letterSpacing: 0, wordSpacing: 0, stretch: 1, leading: 0, rise: 0, mode: 0 };
    content(parts.map(textOf).join("\n"), resources, start, 0);
    return out;
  }

  // The tree of pages, in which a page has from those above it what it doesn't say itself.
  const catalog = [...objects.values()].map((o) => o.value).filter((v) => isDict(v) && at(v, "Type") === "/Catalog" && at(v, "Pages")).at(-1);
  if (!catalog) throw damaged();
  const list = [];
  const seen = new Set();
  let total = 0;
  (function walk(node, above, depth) {
    if (!isDict(node) || seen.has(node) || depth > MAX.depth) return;
    seen.add(node);
    const own = { ...above };
    for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"]) own[key] = at(node, key) ?? own[key];
    const kids = at(node, "Kids");
    if (Array.isArray(kids)) for (const kid of kids) walk(get(kid), own, depth + 1);
    else if (++total <= MAX.pages) list.push([node, own]);
  })(at(catalog, "Pages"), {}, 0);
  if (!list.length) throw damaged();

  const pages = list.map(([page, own]) => {
    const box = (own.CropBox ?? own.MediaBox)?.map?.(get);
    const [a, b, c, d] = box?.length === 4 && box.every(Number.isFinite) ? box : [0, 0, 612, 792];
    const paper = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    const [wide, high] = [paper[2] - paper[0], paper[3] - paper[1]];
    if (!(wide > 10 && high > 10 && wide < 20_000 && high < 20_000)) throw damaged();
    const turned = (((own.Rotate ?? 0) % 360) + 360) % 360;
    // From the bottom left corner up to the top left corner down, turned the way the page is shown.
    const base = { 90: [0, 1, 1, 0, -paper[1], -paper[0]], 180: [-1, 0, 0, 1, paper[2], -paper[1]], 270: [0, -1, -1, 0, paper[3], paper[2]] }[turned] ?? [1, 0, 0, -1, -paper[0], paper[3]];
    return draw(page, own.Resources, base, turned % 180 ? high : wide, turned % 180 ? wide : high);
  });
  const about = objects.size && [...objects.values()].map((o) => o.value).findLast((v) => isDict(v) && v.Producer);
  const save = pictures(file, space);
  return { pages, total, print, madeWith: get(about?.Producer) instanceof Str ? get(about.Producer).bytes : undefined, scripts: file.count.scripts, save };
}
