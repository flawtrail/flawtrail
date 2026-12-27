// Prints how a Word template looks, as JSON, in the units a Flawtrail theme uses:
//
//   node read-word.mjs <template.docx> <new folder for its pictures>
//
// Nothing to install. The file can come from anywhere, so it is only read:
// macros don't run, nothing is fetched, no name in it decides where something
// is written, and a file that unpacks to more than it should is refused. It
// prints the text of the cover, headers and footers, and none of the rest.

import { posix } from "node:path";
import { inflateRawSync } from "node:zlib";
import { MB, Problem, clean, round, run as start, words } from "./common.mjs";

const MAX = { parts: 5000, xml: 30 * MB, picture: 10 * MB, unpacked: 120 * MB, elements: 1_500_000, depth: 300, pictures: 40 };

const damaged = () => new Problem("This file is damaged, or it isn't a Word file.");

// ── The archive ──

function openZip(zip) {
  if (zip.length < 22) throw damaged();
  if (zip.toString("latin1", 0, 5) === "%PDF-") throw new Problem("This is a PDF. Read it with read-pdf.mjs.");
  if (zip.readUInt32BE(0) === 0xd0cf11e0) throw new Problem("This is an old Word file (.doc), or one with a password. Open it in Word, and save it as .docx without a password.");
  let end = zip.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < first) throw damaged();
  const count = zip.readUInt16LE(end + 10);
  if (count > MAX.parts) throw new Problem("This file has far more parts than a Word template.");
  const parts = new Map();
  for (let i = 0, at = zip.readUInt32LE(end + 16); i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw damaged();
    const name = zip.toString("utf8", at + 46, at + 46 + zip.readUInt16LE(at + 28));
    parts.set(name.replace(/^\/+/, "").toLowerCase(), { locked: zip.readUInt16LE(at + 8) & 1, method: zip.readUInt16LE(at + 10), packed: zip.readUInt32LE(at + 20), size: zip.readUInt32LE(at + 24), start: zip.readUInt32LE(at + 42) });
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  let left = MAX.unpacked;
  return {
    has: (name) => parts.has(name),
    names: [...parts.keys()],
    /** Unpacks one part, to exactly the size it says and never more than `max`. */
    read(name, max) {
      const p = parts.get(name);
      if (!p) return null;
      if (p.locked) throw new Problem("This file has a password.");
      if (p.size > max || p.size > left) throw new Problem("Something in this file is much too large for a template. Take out what isn't the template, and save it again.");
      left -= p.size;
      if (zip.readUInt32LE(p.start) !== 0x04034b50) throw damaged();
      const from = p.start + 30 + zip.readUInt16LE(p.start + 26) + zip.readUInt16LE(p.start + 28);
      const data = zip.subarray(from, from + p.packed);
      let out = data;
      if (p.method === 8) {
        try {
          out = inflateRawSync(data, { maxOutputLength: Math.max(1, p.size) });
        } catch {
          throw damaged();
        }
      } else if (p.method !== 0) throw damaged();
      if (out.length !== p.size) throw damaged();
      return out;
    },
  };
}

// ── Its XML ──

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const decode = (s) =>
  s.includes("&") ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{1,8}));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  }) : s;
/** w:val is val, but r:id stays r:id: a drawing has an id of its own beside it. */
const local = (name) => (name.startsWith("r:") ? name : name.slice(name.indexOf(":") + 1));

/** Elements as { name, attrs, kids, text }. It knows no document types and no entities of its own, which Word never writes. */
function parseXml(xml) {
  const root = { name: "", attrs: {}, kids: [], text: "" };
  const open = [root];
  let elements = 0;
  for (let at = 0; ; ) {
    const lt = xml.indexOf("<", at);
    const text = xml.slice(at, lt < 0 ? undefined : lt);
    if (text.trim() || (text && open.at(-1).name === "t")) open.at(-1).text += decode(text);
    if (lt < 0) break;
    if (xml.startsWith("<?", lt) || xml.startsWith("<!--", lt)) {
      const close = xml[lt + 1] === "?" ? "?>" : "-->";
      at = xml.indexOf(close, lt + 2) + close.length;
      if (at < close.length) throw damaged();
      continue;
    }
    if (xml[lt + 1] === "!") throw new Problem("This file declares things that Word never writes. It wasn't read any further.");
    if (xml[lt + 1] === "/") {
      const gt = xml.indexOf(">", lt);
      const done = open.pop();
      if (gt < 0 || !open.length || local(xml.slice(lt + 2, gt).trim()) !== done.name) throw damaged();
      // The same thing written for new and for old versions of Word: only one of them counts.
      if (done.name === "AlternateContent") {
        const chosen = kid(done, "Choice") ?? kid(done, "Fallback");
        open.at(-1).kids.splice(-1, 1, ...(chosen?.kids ?? []));
      }
      at = gt + 1;
      continue;
    }
    if (++elements > MAX.elements) throw new Problem("There is a very long document in this file. Take out its text, keep the styles, and save it again.");
    let i = lt + 1;
    while (i < xml.length && !/[\s/>]/.test(xml[i])) i++;
    const el = { name: local(xml.slice(lt + 1, i)), attrs: { __proto__: null }, kids: [], text: "" };
    open.at(-1).kids.push(el);
    for (;;) {
      while (/\s/.test(xml[i] ?? "")) i++;
      if (xml[i] === ">" || xml.startsWith("/>", i)) break;
      const eq = xml.indexOf("=", i);
      const quote = eq < 0 ? undefined : /["']/.exec(xml.slice(eq + 1, eq + 10))?.[0];
      const from = quote ? xml.indexOf(quote, eq) + 1 : 0;
      const to = quote ? xml.indexOf(quote, from) : -1;
      if (to < 0 || eq - i > 200) throw damaged();
      el.attrs[local(xml.slice(i, eq).trim())] = decode(xml.slice(from, to));
      i = to + 1;
    }
    if (xml[i] === ">") {
      open.push(el);
      if (open.length > MAX.depth) throw damaged();
      at = i + 1;
    } else at = i + 2;
  }
  if (open.length !== 1) throw damaged();
  return root;
}

const kid = (el, ...names) => names.reduce((at, name) => at?.kids.find((k) => k.name === name), el);
const kids = (el, name) => el?.kids.filter((k) => k.name === name) ?? [];
const val = (el, name, attr = "val") => kid(el, name)?.attrs[attr];
/** Every element inside, in order. `not`: what isn't looked into. */
function* inside(el, not = () => false) {
  for (const k of el?.kids ?? []) {
    yield k;
    if (!not(k)) yield* inside(k, not);
  }
}
const isOn = (el) => !!el && !["0", "false", "off", "none"].includes(el.attrs.val);

// ── Units and colours ──

const mm = (twips) => (twips === undefined ? undefined : round((Number(twips) / 1440) * 25.4));
const emu = (n) => (n === undefined ? undefined : round(Number(n) / 36000));
const pt = (twips) => (twips === undefined ? undefined : round(Number(twips) / 20));
const hexOf = (v) => (/^[0-9a-f]{6}$/i.test(v ?? "") ? `#${v.toLowerCase()}` : undefined);

/** A colour with its lightness changed, the way Word makes lighter and darker shades of a theme colour. */
function relight(hex, change) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (max + min) / 2;
  const d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const light = Math.min(1, Math.max(0, change(l)));
  const c = (1 - Math.abs(2 * light - 1)) * s;
  const at = (n) => {
    const k = (n + h * 2) % 12;
    return light - (c / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${[at(0), at(8), at(4)].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0")).join("")}`;
}
const NAMES = { text1: "dk1", tx1: "dk1", dark1: "dk1", background1: "lt1", bg1: "lt1", light1: "lt1", text2: "dk2", tx2: "dk2", dark2: "dk2", background2: "lt2", bg2: "lt2", light2: "lt2", hyperlink: "hlink", followedhyperlink: "folhlink" };

/** What Word fills in, as the marks that a theme's header and footer know. */
const PROPERTIES = { title: "{title}", subject: "{subtitle}", creator: "{author}", author: "{author}", lastsavedby: "{author}", company: "{company}", publishdate: "{date}", revision: "{version}", version: "{version}" };

// ── The template ──

function readTemplate(zip, savePicture) {
  const xml = (name) => {
    const bytes = name && zip.read(name, MAX.xml);
    if (!bytes) return null;
    const root = parseXml(bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le", 2) : bytes.toString("utf8").replace(/^\uFEFF/, ""));
    for (const box of inside(root)) {
      const mark = box.name === "sdt" && boxMark(box);
      if (mark) for (const p of inside(box)) if (p.name === "p") p.mark ??= mark;
    }
    return root;
  };
  /** What a part points at, by id. An address outside the file is only noted. */
  let outside = 0;
  const relations = (part) => {
    const out = new Map();
    for (const r of kid(xml(posix.join(posix.dirname(part), "_rels", `${posix.basename(part)}.rels`)), "Relationships")?.kids ?? []) {
      const external = r.attrs.TargetMode === "External";
      const type = String(r.attrs.Type).split("/").at(-1);
      if (external && type !== "hyperlink") outside++;
      const target = String(r.attrs.Target ?? "").toLowerCase();
      out.set(r.attrs.Id, { type, part: external ? null : posix.normalize(target.startsWith("/") ? target.slice(1) : posix.join(posix.dirname(part), target)) });
    }
    return out;
  };
  const linked = (rels, type) => [...rels.values()].find((r) => r.type === type)?.part;

  const main = linked(relations("."), "officeDocument") ?? "word/document.xml";
  const doc = kid(xml(main), "document");
  const body = kid(doc, "body");
  if (!body) throw new Problem("There is no Word document in this file.");
  const rels = relations(main);
  const styleSheet = kid(xml(linked(rels, "styles")), "styles");
  const theme = kid(xml(linked(rels, "theme")), "theme", "themeElements");
  const settings = kid(xml(linked(rels, "settings")), "settings");
  const numbering = kid(xml(linked(rels, "numbering")), "numbering");
  const notCarried = [];

  // Colours and fonts of the Office theme
  const scheme = Object.fromEntries((kid(theme, "clrScheme")?.kids ?? []).flatMap((c) => {
    const hex = hexOf(c.kids[0]?.attrs.lastClr ?? c.kids[0]?.attrs.val);
    return hex && /^\w{2,8}$/.test(c.name) ? [[c.name.toLowerCase(), hex]] : [];
  }));
  const fromTheme = (name) => scheme[NAMES[String(name).toLowerCase()] ?? String(name).toLowerCase()];
  /** The colour on an element of the text. Word writes it out, other programs sometimes only name it. */
  const colorOn = (el, attr = "val", name = "themeColor", tint = "themeTint", shade = "themeShade") => {
    if (!el) return undefined;
    const said = hexOf(el.attrs[attr]);
    const named = !said && el.attrs[name] && fromTheme(el.attrs[name]);
    if (!named) return said;
    const [t, s] = [tint, shade].map((k) => (el.attrs[k] ? parseInt(el.attrs[k], 16) / 255 : 1));
    return relight(named, (l) => l * s * t + (1 - t));
  };
  const fillOn = (el) => colorOn(el, "fill", "themeFill", "themeFillTint", "themeFillShade");
  /** The colour in a drawing. */
  const drawn = (el) => {
    const c = el?.kids.find((k) => /Clr$/.test(k.name));
    const hex = c && (hexOf(c.attrs.lastClr ?? c.attrs.val) ?? fromTheme(c.attrs.val));
    if (!hex) return undefined;
    const by = (name) => (kid(c, name) ? Number(val(c, name)) / 100000 : undefined);
    const [mod, off, tint, shade] = ["lumMod", "lumOff", "tint", "shade"].map(by);
    return relight(hex, (l) => (l * (mod ?? 1) + (off ?? 0)) * (shade ?? 1) * (tint ?? 1) + (1 - (tint ?? 1)));
  };
  const fontOf = (which) => words(kid(theme, "fontScheme", which, "latin")?.attrs.typeface) || undefined;
  const themeFonts = clean({ headings: fontOf("majorFont"), text: fontOf("minorFont") });

  // Styles, with what they take from the one they are based on
  const styles = new Map(kids(styleSheet, "style").map((s) => [s.attrs.styleId, { id: s.attrs.styleId, name: val(s, "name") ?? "", type: s.attrs.type, based: val(s, "basedOn"), own: s.attrs.customStyle === "1", el: s }]));
  const byName = (name, type = "paragraph") => [...styles.values()].find((s) => s.type === type && s.name.toLowerCase() === name);
  const chain = (id) => {
    const out = [];
    for (let s = styles.get(id); s && !out.includes(s); s = styles.get(s.based)) out.unshift(s);
    return out;
  };

  function run(look, rPr) {
    if (!rPr) return look;
    const fonts = kid(rPr, "rFonts")?.attrs;
    const font = fonts?.asciiTheme ? themeFonts[/^major/i.test(fonts.asciiTheme) ? "headings" : "text"] : (fonts?.ascii ?? fonts?.hAnsi);
    if (font) look.font = words(font);
    const size = Number(val(rPr, "sz"));
    if (size) look.size = size / 2;
    const color = kid(rPr, "color");
    if (color) look.color = colorOn(color);
    for (const [key, name] of [["bold", "b"], ["italic", "i"], ["uppercase", "caps"], ["smallCaps", "smallCaps"], ["underline", "u"], ["hidden", "vanish"]]) if (kid(rPr, name)) look[key] = isOn(kid(rPr, name)) || undefined;
    if (kid(rPr, "spacing")) look.spacing = Number(val(rPr, "spacing")) / 20;
    const behind = fillOn(kid(rPr, "shd"));
    if (behind) look.behind = behind;
    return look;
  }
  const borders = (el) => clean(Object.fromEntries((el?.kids ?? []).filter((b) => /^\w{2,8}$/.test(b.name)).map((b) => [b.name, ["nil", "none"].includes(b.attrs.val) ? undefined : clean({ color: colorOn(b, "color"), width: round(Number(b.attrs.sz) / 8) })])));
  function paragraph(look, pPr) {
    if (!pPr) return look;
    const align = val(pPr, "jc");
    if (align) look.align = { center: "center", right: "right", end: "right", both: "justify", distribute: "justify" }[align] ?? "left";
    const space = kid(pPr, "spacing")?.attrs ?? {};
    if (space.before !== undefined) look.before = pt(space.before);
    if (space.after !== undefined) look.after = pt(space.after);
    if (space.line) look.line = space.lineRule && space.lineRule !== "auto" ? { points: pt(space.line) } : { times: Number(space.line) / 240 };
    const indent = kid(pPr, "ind")?.attrs;
    if (indent) look.indent = mm(indent.left ?? indent.start) || undefined;
    const fill = fillOn(kid(pPr, "shd"));
    if (fill) look.behind = fill;
    if (kid(pPr, "pBdr")) look.borders = borders(kid(pPr, "pBdr"));
    if (kid(pPr, "pageBreakBefore")) look.newPage = isOn(kid(pPr, "pageBreakBefore")) || undefined;
    if (val(pPr, "outlineLvl") !== undefined) look.level = Number(val(pPr, "outlineLvl")) + 1;
    for (const t of kids(kid(pPr, "tabs"), "tab")) look.tabs = [...(look.tabs ?? []).filter((x) => x.at !== t.attrs.pos), ...(t.attrs.val === "clear" ? [] : [{ at: t.attrs.pos, kind: t.attrs.val, leader: t.attrs.leader }])].sort((a, b) => a.at - b.at);
    const list = kid(pPr, "numPr");
    if (list) look.list = { ...look.list, ...clean({ id: val(list, "numId"), level: val(list, "ilvl") }) };
    return look;
  }
  const defaults = kid(styleSheet, "docDefaults");
  const known = new Map();
  /** How text in a style looks, before anything is changed by hand. */
  function styleLook(id) {
    if (!known.has(id)) {
      const look = paragraph(run({ font: "Times New Roman", size: 10 }, kid(defaults, "rPrDefault", "rPr")), kid(defaults, "pPrDefault", "pPr"));
      for (const s of chain(id)) paragraph(run(look, kid(s.el, "rPr")), kid(s.el, "pPr"));
      known.set(id, look);
    }
    return { ...known.get(id) };
  }
  const normal = [...styles.values()].find((s) => s.type === "paragraph" && isOn({ attrs: { val: s.el.attrs.default ?? "0" } }))?.id;
  const styleOf = (p) => val(kid(p, "pPr"), "pStyle") ?? normal;
  const textLook = (p, r) => {
    const look = paragraph(styleLook(styleOf(p)), kid(p, "pPr"));
    for (const s of chain(val(kid(r, "rPr"), "rStyle"))) run(look, kid(s.el, "rPr"));
    return run(look, kid(r, "rPr"));
  };
  /** As the theme wants it: a line height is a number of times the size, and Word's "single" is about 1.2 of those. */
  const printed = ({ spacing, line, tabs: _, list: __, hidden: ___, ...look }) =>
    clean({
      ...look,
      lineHeight: line && round(line.points ? line.points / look.size : line.times * 1.2, 2),
      letterSpacing: spacing ? round(spacing / look.size, 3) : undefined,
    });

  /** "1.1" for headings that number themselves. */
  function numberOf(style) {
    const { list } = styleLook(style.id);
    const abstract = (id, seen = 0) => {
      const a = kids(numbering, "abstractNum").find((x) => x.attrs.abstractNumId === val(kids(numbering, "num").find((n) => n.attrs.numId === id), "abstractNumId"));
      const link = val(a, "numStyleLink");
      return link && seen < 5 ? abstract(styleLook(link).list?.id, seen + 1) : a;
    };
    const levels = list?.id && list.id !== "0" ? kids(abstract(list.id), "lvl") : [];
    const level = levels.find((l) => val(l, "pStyle") === style.id) ?? levels.find((l) => l.attrs.ilvl === (list.level ?? "0"));
    if (!level) return undefined;
    const how = val(level, "numFmt");
    const text = words(val(level, "lvlText"));
    return how === "none" || !text ? undefined : how === "bullet" ? clean({ bullet: /[\uE000-\uF8FF]/u.test(text) ? "a sign from a symbol font" : text, bulletColor: colorOn(kid(level, "rPr", "color")) }) : { number: text.replace(/%\d/g, "1") };
  }

  function fieldMark(code) {
    const [, name = "", rest = ""] = /^\s*(\w+)\s*(.*)$/s.exec(code) ?? [];
    const kind = name.toUpperCase();
    const arg = (/"([^"]*)"|(\S+)/.exec(rest)?.slice(1).find(Boolean) ?? "").toLowerCase();
    if (kind === "HYPERLINK") return null;
    if (kind === "PAGE") return "{page}";
    if (/^(NUMPAGES|SECTIONPAGES)$/.test(kind)) return "{pages}";
    if (/^(DATE|TIME|CREATEDATE|SAVEDATE|PRINTDATE)$/.test(kind)) return "{date}";
    const known = PROPERTIES[kind === "DOCPROPERTY" || (kind === "STYLEREF" && /^(title|subtitle)$/.test(arg)) ? (arg === "subtitle" ? "subject" : arg) : name.toLowerCase()];
    return known ?? `[${words(code)}]`;
  }
  /** The mark for a box that somebody fills in, or null for one that only holds text. What is in it now is a name or a date of one report. */
  function boxMark(sdt) {
    const about = kid(sdt, "sdtPr");
    if (kid(about, "docPartObj")) return null;
    const bound = /:(\w+)(?:\[1\])?$/.exec(val(about, "dataBinding", "xpath") ?? "")?.[1];
    return PROPERTIES[bound?.toLowerCase()] ?? (val(about, "alias") || kid(about, "showingPlcHdr") ? `[${words(val(about, "alias") ?? "to fill in")}]` : null);
  }
  /** What is in a paragraph, in order: texts, tabs, fields and page breaks. `state` goes on where a field spans paragraphs. */
  function pieces(p, state = []) {
    const out = [];
    if (p.mark) return [{ field: p.mark, run: [...inside(p)].find((k) => k.name === "r") }];
    const shown = () => state.every((f) => f.shows);
    const go = (el) => {
      for (const k of el.kids) {
        if (["pPr", "rPr", "del", "moveFrom", "drawing", "pict", "object", "txbxContent"].includes(k.name)) continue;
        if (k.name === "fldSimple") {
          const mark = fieldMark(k.attrs.instr ?? "");
          if (mark === null) go(k);
          else if (shown()) out.push({ field: mark, run: kid(k, "r") });
        } else if (k.name === "sdt") {
          const mark = boxMark(k);
          if (mark === null) go(kid(k, "sdtContent") ?? k);
          else if (shown()) out.push({ field: mark, run: [...inside(k)].find((x) => x.name === "r") });
        } else if (k.name === "r") {
          for (const x of k.kids) {
            if (x.name === "fldChar") {
              const field = state.at(-1);
              const kind = x.attrs.fldCharType;
              if (kind === "begin") state.push({ code: "", shows: false });
              else if (field && !field.done && (kind === "separate" || kind === "end")) {
                const mark = fieldMark(field.code);
                field.done = true;
                field.shows = mark === null;
                if (mark && state.slice(0, -1).every((f) => f.shows)) out.push({ field: mark, run: k });
              }
              if (kind === "end") state.pop();
            } else if (x.name === "instrText" && state.length) state.at(-1).code += x.text.slice(0, 500);
            else if (!shown()) continue;
            else if (x.name === "t") out.push({ text: x.text, run: k });
            else if (x.name === "tab" || x.name === "ptab") out.push({ tab: x.attrs.alignment ?? "next", run: k });
            else if (x.name === "br" || x.name === "cr") out.push(x.attrs.type === "page" ? { page: true } : { text: " ", run: k });
          }
        } else go(k);
      }
    };
    go(p);
    return out;
  }
  const isHidden = (p, r) => !!textLook(p, r).hidden;
  const textOf = (p, list) => words(list.filter((x) => !x.run || !isHidden(p, x.run)).map((x) => x.text ?? x.field ?? (x.tab ? " " : "")).join(""));

  /** Paragraphs and tables, in order, wherever Word has wrapped them. */
  function* blocks(el, gallery = "") {
    for (const k of el?.kids ?? []) {
      if (k.name === "p" || k.name === "tbl") yield { el: k, gallery };
      else if (k.name === "sdt") yield* blocks(kid(k, "sdtContent"), gallery || (val(kid(k, "sdtPr", "docPartObj"), "docPartGallery") ?? ""));
      else if (["customXml", "ins", "smartTag"].includes(k.name)) yield* blocks(k, gallery);
    }
  }
  const cellsOf = (row) => kids(row, "tc").concat(kids(row, "sdt").flatMap((s) => kids(kid(s, "sdtContent"), "tc")));
  const paragraphsIn = (el) => (el.name === "tbl" ? kids(el, "tr").flatMap(cellsOf).flatMap(paragraphsIn) : [...blocks(el)].flatMap((b) => (b.el.name === "p" ? [b.el] : paragraphsIn(b.el))));

  // Sections: page size, margins, and which header and footer belong to them
  const sections = [...inside(body, (k) => k.name === "tbl")].filter((k) => k.name === "sectPr").map((el) => ({ el, headers: {}, footers: {} }));
  for (const [i, s] of sections.entries())
    for (const [key, name] of [["headers", "headerReference"], ["footers", "footerReference"]]) {
      Object.assign(s[key], sections[i - 1]?.[key]);
      for (const r of kids(s.el, name)) s[key][r.attrs.type ?? "default"] = rels.get(r.attrs["r:id"])?.part;
    }
  const pageOf = (s) => {
    const [size, m] = [kid(s?.el, "pgSz")?.attrs ?? {}, kid(s?.el, "pgMar")?.attrs ?? {}];
    const [width, height] = [mm(size.w ?? 11906), mm(size.h ?? 16838)];
    const short = Math.min(width, height);
    const near = Object.entries({ A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] }).sort((a, b) => Math.abs(a[1][0] - short) + Math.abs(a[1][1] - Math.max(width, height)) - Math.abs(b[1][0] - short) - Math.abs(b[1][1] - Math.max(width, height)))[0];
    const exact = Math.abs(near[1][0] - short) < 2 && Math.abs(near[1][1] - Math.max(width, height)) < 2;
    return { size: exact ? near[0] : `not one Flawtrail has; ${near[0]} is nearest`, orientation: width > height ? "landscape" : "portrait", width, height, margins: { top: Math.abs(mm(m.top ?? 1440)), right: mm(m.right ?? 1440), bottom: Math.abs(mm(m.bottom ?? 1440)), left: round(mm(m.left ?? 1440) + (mm(m.gutter) ?? 0)) }, headerFromTop: mm(m.header), footerFromBottom: mm(m.footer) };
  };

  // Drawings: pictures, and shapes with a colour
  /** What is drawn in an element: where on the page, how large, and what. */
  function drawings(el, from, page, where) {
    const out = [];
    const picture = (blip, size) => {
      const svg = [...inside(blip)].find((k) => k.name === "svgBlip");
      const files = [svg, blip].flatMap((b) => {
        const part = b && from.get(b.attrs["r:embed"] ?? b.attrs["r:id"])?.part;
        const saved = part && savePicture(zip, part, where, size);
        return saved ? [saved] : [];
      });
      return files.length ? files.join(", also as ") : blip.attrs["r:link"] ? "is kept outside the file, and wasn't fetched" : undefined;
    };
    const shape = (sp, box) => {
      const pr = kid(sp, "spPr");
      const fillRef = kid(sp, "style", "fillRef");
      const gradient = kids(kid(pr, "gradFill", "gsLst"), "gs").map(drawn).filter(Boolean);
      const blip = kid(pr, "blipFill", "blip") ?? kid(sp, "blipFill", "blip");
      const text = [...inside(kid(sp, "txbx"))].filter((k) => k.name === "p").flatMap(saying);
      const fill = kid(pr, "solidFill") ? drawn(kid(pr, "solidFill")) : kid(pr, "noFill") || gradient.length || blip || !Number(fillRef?.attrs.idx) ? undefined : drawn(fillRef);
      const line = kid(pr, "ln", "noFill") ? undefined : drawn(kid(pr, "ln", "solidFill"));
      const form = kid(pr, "custGeom") ? "drawn by hand" : /^\w{2,30}$/.exec(val(pr, "prstGeom", "prst") ?? "")?.[0];
      const it = clean({ picture: blip && picture(blip, box), shape: sp.name === "pic" ? undefined : form, fill, gradient, line, texts: text, turned: Number(kid(pr, "xfrm")?.attrs.rot) ? round(Number(kid(pr, "xfrm").attrs.rot) / 60000) : undefined });
      if (it.picture || it.fill || it.gradient || it.line || it.texts) out.push({ ...it, ...clean(box) });
    };
    /** A group has a scale of its own. */
    const group = (g, box) => {
      const x = kid(g, "grpSpPr", "xfrm");
      const [off, ext] = [kid(x, "chOff")?.attrs ?? { x: 0, y: 0 }, kid(x, "chExt")?.attrs];
      for (const k of g.kids) {
        const own = kid(k, k.name === "grpSp" || k.name === "wgp" ? "grpSpPr" : "spPr", "xfrm");
        if (!own) continue;
        const [sx, sy] = [box.width / emu(ext?.cx) || 1, box.height / emu(ext?.cy) || 1];
        const at = kid(own, "off")?.attrs ?? off;
        const part = { x: box.x === undefined ? undefined : round(box.x + emu(at.x - off.x) * sx), y: box.y === undefined ? undefined : round(box.y + emu(at.y - off.y) * sy), width: round(emu(kid(own, "ext")?.attrs.cx) * sx), height: round(emu(kid(own, "ext")?.attrs.cy) * sy) };
        if (k.name === "grpSp" || k.name === "wgp") group(k, part);
        else shape(k, part);
      }
    };
    /** From the top left corner of the page, when Word says it that way. */
    const place = (pos, whole, size, before, after) => {
      if (!pos) return undefined;
      const onPage = pos.attrs.relativeFrom === "page";
      if (!onPage && !["margin", "column", "leftMargin", "topMargin"].includes(pos.attrs.relativeFrom)) return undefined;
      const [start, room] = onPage || /Margin$/.test(pos.attrs.relativeFrom) ? [0, whole] : [before, whole - before - after];
      const share = pos.kids.find((k) => /^pctPos/.test(k.name));
      if (share) return round(start + (Number(share.text) / 100000) * room);
      const align = kid(pos, "align")?.text;
      if (align) return round(start + { center: (room - size) / 2, right: room - size, bottom: room - size }[align] || start);
      return round(start + (emu(kid(pos, "posOffset")?.text || 0) ?? 0));
    };
    for (const d of inside(el, (k) => k.name === "drawing" || k.name === "pict")) {
      if (d.name === "drawing") {
        const at = d.kids[0];
        const share = (name) => {
          const s = at?.kids.find((k) => k.name === name);
          return s && Number(s.kids[0]?.text) ? (Number(s.kids[0].text) / 100000) * (name === "sizeRelH" ? page.width - (s.attrs.relativeFrom === "page" ? 0 : page.margins.left + page.margins.right) : page.height - (s.attrs.relativeFrom === "page" ? 0 : page.margins.top + page.margins.bottom)) : undefined;
        };
        const width = round(share("sizeRelH")) ?? emu(kid(at, "extent")?.attrs.cx);
        const height = round(share("sizeRelV")) ?? emu(kid(at, "extent")?.attrs.cy);
        const box = { x: place(kid(at, "positionH"), page.width, width, page.margins.left, page.margins.right), y: place(kid(at, "positionV"), page.height, height, page.margins.top, page.margins.bottom), width, height };
        const data = kid(at, "graphic", "graphicData");
        for (const k of data?.kids ?? []) {
          if (k.name === "pic" || k.name === "wsp") shape(k, box);
          else if (k.name === "wgp") group(k, box);
          else notCarried.push(`A ${k.name === "chart" ? "chart" : "drawing of a kind of its own"} in the ${where}.`);
        }
      } else
        for (const v of inside(d)) {
          if (v.name === "textpath" && v.attrs.string) out.push({ watermark: words(v.attrs.string) });
          const style = Object.fromEntries(String(v.attrs.style ?? "").split(";").map((s) => s.split(":").map((x) => x.trim())));
          const long = (s) => ({ pt: 25.4 / 72, in: 25.4, mm: 1, cm: 10 })[/[a-z]+$/.exec(s ?? "")?.[0]] * parseFloat(s);
          if (["rect", "roundrect", "shape", "oval"].includes(v.name)) {
            const data = kid(v, "imagedata");
            const box = { width: round(long(style.width)), height: round(long(style.height)) };
            const it = clean({ picture: data && picture(data, box), fill: v.attrs.filled === "f" || data || kid(v, "textpath") ? undefined : hexOf(/^#?([0-9a-f]{6})/i.exec(v.attrs.fillcolor ?? "")?.[1]) });
            if (it.picture || it.fill) out.push({ ...it, ...clean(box) });
          }
        }
    }
    return out;
  }
  const paragraphText = (p) => textOf(p, pieces(p));
  /** The words of a paragraph, and how most of them look. */
  const saying = (p) => {
    const list = pieces(p);
    const text = textOf(p, list);
    const mostly = list.filter((x) => x.run && (x.text ?? x.field)?.trim()).sort((x, y) => (y.text ?? y.field).length - (x.text ?? x.field).length)[0];
    return text ? [{ text, style: words(styles.get(styleOf(p))?.name), look: printed(textLook(p, mostly?.run)) }] : [];
  };

  /** A header or footer as the three places a theme has, one entry for each line of it. */
  function bar(part, page, where) {
    const root = part && xml(part)?.kids[0];
    if (!root) return undefined;
    const lines = [];
    let look;
    let rule;
    const add = (line, p, el) => {
      const [first] = [...inside(p)].filter((k) => k.name === "r" && kid(k, "t"));
      const filled = clean(line);
      look ??= Object.keys(filled).length ? printed(textLook(p, first ?? { kids: [] })) : undefined;
      const edges = el ? undefined : textLook(p, { kids: [] }).borders;
      const edge = edges?.[where.includes("header") ? "bottom" : "top"];
      if (edge) rule ??= edge;
      if (Object.keys(filled).length) lines.push(filled);
    };
    for (const { el } of blocks(root)) {
      if (el.name === "tbl") {
        const all = { ...borders(kid(kid(chain(val(kid(el, "tblPr"), "tblStyle")).at(-1)?.el, "tblPr"), "tblBorders")), ...borders(kid(el, "tblPr", "tblBorders")) };
        rule ??= all[where.includes("header") ? "bottom" : "top"];
        for (const row of kids(el, "tr")) {
          const cells = cellsOf(row).map((c) => words(paragraphsIn(c).map(paragraphText).filter(Boolean).join(" ")));
          const p = cellsOf(row).flatMap(paragraphsIn).find((x) => paragraphText(x)) ?? { kids: [] };
          add({ left: cells[0], center: cells.length > 2 ? words(cells.slice(1, -1).join(" ")) : undefined, right: cells.length > 1 ? cells.at(-1) : undefined }, p, el);
        }
        continue;
      }
      const { align, tabs = [] } = textLook(el, { kids: [] });
      const texts = [[]];
      const places = [["center", "right"].includes(align) ? align : "left"];
      for (const x of pieces(el)) {
        if (!x.tab) texts.at(-1).push(x);
        else {
          places.push(["left", "center", "right"].includes(x.tab) ? x.tab : tabs[texts.length - 1]?.kind === "center" ? "center" : ["right", "end"].includes(tabs[texts.length - 1]?.kind) ? "right" : places.at(-1));
          texts.push([]);
        }
      }
      const line = {};
      texts.forEach((t, i) => (line[places[i]] = words(`${line[places[i]] ?? ""} ${textOf(el, t)}`)));
      add(line, el);
    }
    const drawn = drawings(root, relations(part), page, where);
    const result = clean({ lines, look, rule, drawings: drawn });
    return Object.keys(result).length ? result : undefined;
  }

  // Where the cover ends: Word's own cover, or what is before the first break, heading or contents
  const all = [...blocks(body)];
  const isContents = (b) => /table of contents/i.test(b.gallery) || (b.el.name === "p" && ([...inside(b.el)].some((k) => (k.name === "instrText" && /^\s*TOC\s/.test(k.text)) || (k.name === "fldSimple" && /^\s*TOC\s/.test(k.attrs.instr ?? ""))) || /^toc/i.test(styles.get(styleOf(b.el))?.name ?? "")));
  let end = all.findIndex((b) => !/cover/i.test(b.gallery));
  let ends = end > 0 ? "It is one of Word's covers." : "";
  for (let i = 0; !ends && i < all.length; i++) {
    const { el } = all[i];
    const look = el.name === "p" ? textLook(el, { kids: [] }) : {};
    if (isContents(all[i]) || (el.name === "p" && (look.level === 1 || (look.newPage && i > 0)))) [end, ends] = [i, "It is what stands before the first heading, contents or new page."];
    else if (el.name === "p" && kid(el, "pPr", "sectPr")) [end, ends] = [i + 1, "It is the first section."];
    else if (el.name === "p" && pieces(el).some((x) => x.page)) [end, ends] = [i + 1, "It is what stands before the first page break."];
  }
  const firstSection = sections.length > 1 && all.slice(0, end).some((b) => kid(b.el, "pPr", "sectPr"));
  const own = isOn(kid(sections[0]?.el, "titlePg"));
  const coverPage = pageOf(sections[0]);
  const coverBar = (key) => (own ? sections[0]?.[key].first : firstSection ? sections[0]?.[key].default : undefined);
  const coverBlocks = ends ? all.slice(0, end) : [];
  const said = coverBlocks.flatMap((b) => {
    if (b.el.name === "tbl") return [clean({ table: kids(b.el, "tr").slice(0, 12).map((r) => cellsOf(r).map((c) => words(paragraphsIn(c).map(paragraphText).filter(Boolean).join(" ")))), look: paragraphsIn(b.el).filter((p) => paragraphText(p)).slice(0, 1).map((p) => printed(textLook(p, [...inside(p)].find((k) => k.name === "r"))))[0], behind: fillOn([...inside(b.el)].find((k) => k.name === "shd" && fillOn(k))) })];
    return saying(b.el);
  });
  const cover = clean({ texts: said.slice(0, 40), drawings: coverBlocks.flatMap((b) => drawings(b.el, rels, coverPage, "cover")), header: ends && bar(coverBar("headers"), coverPage, "cover's header"), footer: ends && bar(coverBar("footers"), coverPage, "cover's footer") });
  const isCover = cover.drawings || cover.header?.drawings || cover.texts?.some((t) => /title/i.test(t.style ?? "") || t.look?.size >= 20);

  // The body: the section with the most in it
  const share = sections.map(() => 0);
  let at = 0;
  for (const [i, b] of all.entries()) {
    if (!isCover || i >= end) share[at]++;
    if (kid(b.el, "pPr", "sectPr") && at < sections.length - 1) at++;
  }
  const text = sections[share.indexOf(Math.max(...share))];
  const page = pageOf(text);

  // Styles as they are, and as the text uses them
  const NAMED = { text: "normal", textBody: "body text", title: "title", subtitle: "subtitle", h1: "heading 1", h2: "heading 2", h3: "heading 3", h4: "heading 4", caption: "caption", quote: "quote", code: "html preformatted", bullets: "list bullet", numbers: "list number", tocHeading: "toc heading", toc1: "toc 1", toc2: "toc 2" };
  const named = clean(Object.fromEntries(Object.entries(NAMED).map(([key, name]) => {
    const s = byName(name);
    return [key, s && { ...printed(styleLook(s.id)), ...numberOf(s) }];
  })));
  const link = byName("hyperlink", "character");
  if (link) named.link = printed(run({}, kid(link.el, "rPr")));

  const used = new Map();
  const count = (p) => {
    for (const x of pieces(p, count.fields)) {
      if (!x.run || !x.text?.trim()) continue;
      const id = styleOf(p) ?? "";
      const entry = used.get(id) ?? used.set(id, { letters: 0, looks: new Map() }).get(id);
      const look = JSON.stringify(printed(textLook(p, x.run)));
      entry.letters += x.text.length;
      entry.looks.set(look, (entry.looks.get(look) ?? 0) + x.text.length);
    }
  };
  count.fields = [];
  const rest = all.slice(isCover ? end : 0).filter((b) => !/table of contents/i.test(b.gallery));
  for (const b of rest) if (b.el.name === "p") count(b.el);
  const inUse = [...used].sort((a, b) => b[1].letters - a[1].letters).slice(0, 14).map(([id, u]) => {
    const look = JSON.parse([...u.looks].sort((a, b) => b[1] - a[1])[0][0]);
    const plain = printed(styleLook(id));
    const s = styles.get(id);
    const isNamed = Object.values(NAMED).includes(s?.name.toLowerCase());
    // By hand: what somebody changed on the text itself, which counts more than the style.
    const byHand = clean(Object.fromEntries(Object.entries(look).filter(([k, v]) => JSON.stringify(plain[k]) !== JSON.stringify(v))));
    return clean({ style: words(s?.name ?? "none"), letters: u.letters, look: isNamed ? undefined : { ...look, ...(s && numberOf(s)) }, byHand: isNamed ? byHand : undefined });
  });

  // Tables, by how they look. What the style Normal changes itself is stronger than the table's style, also in Word.
  const tables = new Map();
  const start = run({ size: 10 }, kid(defaults, "rPrDefault", "rPr"));
  const stronger = Object.fromEntries(Object.entries(run({}, kid(styles.get(normal)?.el, "rPr"))).filter(([k, v]) => v !== start[k]));
  for (const { el } of rest) {
    if (el.name !== "tbl") continue;
    const family = chain(val(kid(el, "tblPr"), "tblStyle"));
    const part = (type) => family.flatMap((s) => kids(s.el, "tblStylePr").filter((x) => x.attrs.type === type));
    const last = (list, get) => list.map(get).filter(Boolean).at(-1);
    const flags = kid(el, "tblPr", "tblLook")?.attrs ?? {};
    const bits = parseInt(flags.val ?? "0", 16);
    const has = (name, bit) => (flags[name] === undefined ? !!(bits & bit) : isOn({ attrs: { val: flags[name] } }));
    const rows = kids(el, "tr");
    const cellFill = (row) => fillOn(kid(cellsOf(row)[0], "tcPr", "shd"));
    const firstText = (row) => {
      const p = row && cellsOf(row).flatMap(paragraphsIn).find((x) => paragraphText(x));
      const r = p && [...inside(p)].find((k) => k.name === "r" && kid(k, "t"));
      return r ? run(chain(styleOf(p)).reduce((l, s) => (s.id === normal ? { ...l, ...stronger } : run(l, kid(s.el, "rPr"))), {}), kid(r, "rPr")) : {};
    };
    const top = has("firstRow", 0x20) ? part("firstRow") : [];
    const head = firstText(rows[0]);
    const lead = has("firstColumn", 0x80) ? part("firstCol") : [];
    const fills = rows.slice(1).map(cellFill);
    const stripe = (!has("noHBand", 0x200) && (last(part("band1Horz"), (x) => fillOn(kid(x, "tcPr", "shd"))) ?? last(part("band2Horz"), (x) => fillOn(kid(x, "tcPr", "shd"))))) || (new Set(fills).size > 1 ? fills.find((f) => f && f !== "#ffffff") : undefined);
    const cellLines = borders(kid(cellsOf(rows[1] ?? rows[0] ?? { kids: [] })[0], "tcPr", "tcBorders"));
    const lines = { ...family.reduce((b, s) => ({ ...b, ...borders(kid(s.el, "tblPr", "tblBorders")) }), {}), ...borders(kid(el, "tblPr", "tblBorders")), ...cellLines };
    const upright = lines.insideV ?? (cellLines.left && cellLines.right);
    const margin = last([...family.map((s) => kid(s.el, "tblPr", "tblCellMar")), kid(el, "tblPr", "tblCellMar")], (x) => x);
    const styled = family.reduce((l, s) => run(l, kid(s.el, "rPr")), {});
    const about = clean({
      style: words(family.at(-1)?.name),
      nearest: upright ? "grid" : stripe ? "striped" : lines.insideH || lines.bottom ? "lines" : "minimal",
      header: rows.length > 1 ? clean({ background: cellFill(rows[0]) ?? last(top, (x) => fillOn(kid(x, "tcPr", "shd"))), text: head.color ?? last(top, (x) => colorOn(kid(x, "rPr", "color"))) ?? styled.color ?? start.color, bold: head.bold ?? (top.some((x) => isOn(kid(x, "rPr", "b"))) || undefined), uppercase: head.uppercase ?? (top.some((x) => isOn(kid(x, "rPr", "caps"))) || undefined) }) : undefined,
      firstColumn: clean({ background: last(lead, (x) => fillOn(kid(x, "tcPr", "shd"))), bold: lead.some((x) => isOn(kid(x, "rPr", "b"))) || undefined }),
      stripe,
      lines,
      size: firstText(rows[1]).size ?? styled.size ?? start.size,
      cellPadding: clean({ side: mm(val(margin, "left", "w") ?? val(margin, "start", "w") ?? 108), top: mm(val(margin, "top", "w") ?? 0) }),
    });
    const key = JSON.stringify(about);
    tables.set(key, (tables.get(key) ?? 0) + 1);
  }

  // Contents
  const toc = [...inside(body)].map((k) => (k.name === "instrText" ? k.text : k.name === "fldSimple" ? (k.attrs.instr ?? "") : "")).filter((c) => /^\s*TOC\s/.test(c));
  const contents = toc.find((c) => !/\\c/.test(c));
  if (toc.some((c) => /\\c/.test(c))) notCarried.push("A list of figures or tables: Flawtrail has only the contents.");
  const leader = byName("toc 1") && styleLook(byName("toc 1").id).tabs?.at(-1)?.leader;

  const headers = clean({ all: bar(text?.headers.default, page, "header"), firstPage: !isCover && isOn(kid(text?.el, "titlePg")) ? bar(text.headers.first, page, "header") : undefined });
  const footers = clean({ all: bar(text?.footers.default, page, "footer"), firstPage: !isCover && isOn(kid(text?.el, "titlePg")) ? bar(text.footers.first, page, "footer") : undefined });

  // What a theme has no place for
  if (zip.names.some((n) => /vbaproject|\.bin$/.test(n) && /vba/.test(n))) notCarried.push("Macros. They weren't read or run.");
  if (outside) notCarried.push(`${outside} ${outside === 1 ? "thing" : "things"} kept outside the file, such as a linked picture or a parent template. Nothing was fetched.`);
  if (kid(settings, "evenAndOddHeaders") && isOn(kid(settings, "evenAndOddHeaders"))) notCarried.push("Other headers and footers on even pages.");
  if (new Set(sections.map((s) => pageOf(s).orientation)).size > 1) notCarried.push("Pages that lie down among pages that stand.");
  if (Number(val(text?.el, "cols", "num")) > 1) notCarried.push("Text in columns.");
  if (sections.some((s) => kid(s.el, "pgBorders"))) notCarried.push("A border around the page, unless the theme draws it in background.vue.");
  const lines = [headers, footers].flatMap((h) => Object.values(h)).flatMap((h) => h.lines ?? []);
  if (lines.some((l) => Object.values(l).some((t) => /\[[^\]]+\]/.test(t)))) notCarried.push("Something in [ ] in the header or footer: Flawtrail fills in only the marks in { }.");
  const pictures = [...inside(body)].filter((k) => k.name === "blip" || k.name === "imagedata").length - coverBlocks.flatMap((b) => [...inside(b.el)]).filter((k) => k.name === "blip" || k.name === "imagedata").length;

  const fontTable = kids(kid(xml(linked(rels, "fontTable")), "fonts"), "font");
  const looks = [...Object.values(named), ...inUse.map((u) => ({ ...u.look, ...u.byHand })), ...[cover, ...(cover.drawings ?? [])].flatMap((c) => c.texts ?? []).map((t) => t.look)];
  return clean({
    page: { ...page, hyphenate: isOn(kid(settings, "autoHyphenation")), firstNumber: Number(val(text?.el, "pgNumType", "start") ?? (isCover ? 2 : 1)), background: isOn(kid(settings, "displayBackgroundShape")) ? colorOn(kid(doc, "background"), "color") : undefined },
    colors: scheme,
    fonts: clean({ ofTheTheme: themeFonts, named: [...new Set(looks.map((l) => l?.font).filter(Boolean))], insideTheFile: fontTable.filter((f) => f.kids.some((k) => /^embed/.test(k.name))).map((f) => words(f.attrs.name)) }),
    styles: named,
    inUse,
    header: headers,
    footer: footers,
    cover: isCover ? { how: ends, ...cover } : "none found",
    contents: contents ? { depth: Number(/\\o\s*"\d-(\d)"/.exec(contents)?.[1] ?? 3), leaders: { dot: "dots", underscore: "line", hyphen: "dots" }[leader] ?? "none" } : "none",
    tables: [...tables].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => ({ used: n, ...JSON.parse(k) })),
    picturesInTheText: pictures > 0 ? `${pictures}, not saved` : undefined,
    notCarried: [...new Set(notCarried)],
  });
}

// ── Pictures ──

/** What a picture is, by its first bytes, and its size in pixels. */
function pictureType(b) {
  if (b.length < 44) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return { ext: "png", width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 4) === "GIF8") return { ext: "gif", width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { ext: "webp" };
  if (b.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < b.length && b[at] === 0xff; at += 2 + b.readUInt16BE(at + 2)) if (b[at + 1] >= 0xc0 && b[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[at + 1])) return { ext: "jpg", height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    return { ext: "jpg" };
  }
  if (b.toString("latin1", 40, 44) === " EMF") return { ext: "emf", old: true };
  if (b.readUInt32LE(0) === 0x9ac6cdd7) return { ext: "wmf", old: true };
  if (["II*\0", "MM\0*"].includes(b.toString("latin1", 0, 4))) return { ext: "tif", old: true };
  if (b.toString("latin1", 0, 2) === "BM") return { ext: "bmp", old: true };
  const text = b.toString("utf8", 0, 1024).trimStart();
  return /^(?:<\?xml[^>]*>\s*)?(?:<!--.*?-->\s*)*<svg[\s>]/s.test(text) ? { ext: "svg" } : null;
}
const ACTIVE_SVG = /<script|<foreignobject|<!entity|<!doctype|\son\w+\s*=|javascript:|href\s*=\s*["']\s*(?:https?:)?\/\//i;

/** Keeps each picture once, under a name of ours. */
function album() {
  const saved = new Map();
  return {
    saved,
    save(zip, part, where, size) {
      let p = saved.get(part);
      if (!p) {
        if (saved.size >= MAX.pictures) return undefined;
        const bytes = zip.read(part, MAX.picture);
        const type = bytes && pictureType(bytes);
        if (!type) return undefined;
        const { ext, old, ...pixels } = type;
        const bad = ext === "svg" && ACTIVE_SVG.test(bytes.toString("utf8"));
        p = { file: `picture-${saved.size + 1}.${ext}`, bytes: bad ? null : bytes, ...pixels, where: new Set(), note: bad ? "Not saved: it holds more than a drawing." : old ? "Flawtrail can't show this kind. Ask for it as SVG or PNG, or turn it into one." : undefined };
        saved.set(part, p);
      }
      p.where.add(where);
      if (size?.width && !(p.shown?.width > size.width)) p.shown = { width: size.width, height: size.height };
      return p.file;
    },
  };
}

start("read-word.mjs <template.docx> <folder>", (bytes) => {
  const pictures = album();
  try {
    const look = readTemplate(openZip(bytes), pictures.save);
    return { look, pictures: [...pictures.saved.values()] };
  } catch (e) {
    // Reading past the end of what is there.
    throw e instanceof RangeError ? damaged() : e;
  }
});
