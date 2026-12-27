// Prints how a report looks, from a PDF of it, as JSON, in the units a Flawtrail theme uses:
//
//   node read-pdf.mjs <report.pdf> <new folder for its pictures>
//
// Nothing to install. A PDF has no styles, only letters and shapes at places on a
// page, so this measures them: what most of the text is like, what stands out from
// it, and what is the same on every page. It prints the text of the cover, headers
// and footers and none of the rest, and leaves pictures in the text where they are.
// Nothing in the file runs, and nothing is fetched.

import { Problem, clean, round, run, words } from "./common.mjs";
import { openPdf, usual } from "./pdf.mjs";

const PICTURES = 40;
const mm = (points) => round((points / 72) * 25.4);
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
/** What there is most of, by how much each one weighs. */
function most(list, key, weight = () => 1) {
  const sums = new Map();
  for (const x of list) {
    const k = key(x);
    if (k !== undefined) sums.set(k, (sums.get(k) ?? 0) + weight(x));
  }
  return [...sums].sort((a, b) => b[1] - a[1]).map(([value, weight]) => ({ value, weight }));
}
const SEVERITIES = {
  critical: /^(?:critical|kritisk|kritisch|critique|cr[ií]tic[oa]|kritiek)$/,
  high: /^(?:high|høy|høj|hög|hoch|élevée?|alt[oa]|hoog)$/,
  medium: /^(?:medium|moderate|middels|moderat|medel|mellem|mittel|moyenn?e?|medi[oa]|gemiddeld)$/,
  low: /^(?:low|lav|låg|niedrig|faible|baj[oa]|bass[oa]|laag)$/,
  info: /^(?:info|informational|informative|informativ|information|informasjon|informati[ef]f?|informativ[oa])$/,
};

// ── Lines of text ──

/** Puts letters and words together to pieces: what stands on one line without a wide gap. */
function piecesOf(page, half) {
  const rows = [];
  const flat = page.texts.filter((t) => Math.abs(t.end - t.y) < 0.02 * (t.right - t.x) + 0.1 && t.text.trim());
  for (const t of flat.sort((a, b) => a.y - b.y)) {
    if (rows.at(-1) && t.y - rows.at(-1)[0].y < 2) rows.at(-1).push(t);
    else rows.push([t]);
  }
  return rows.flatMap((row, n) => {
    const out = [];
    for (const t of row.sort((a, b) => a.x - b.x)) {
      const p = out.at(-1);
      const gap = p ? t.x - p.right : Infinity;
      if (gap < 0.9 * Math.max(t.size, p?.size ?? 0)) {
        p.right = Math.max(p.right, t.right);
        p.parts.push(t);
        p.gaps.push(gap / t.size);
      } else out.push({ row: n, x: t.x, y: t.y, right: t.right, size: t.size, parts: [t], gaps: [0] });
    }
    for (const p of out) {
      // Some programs place each letter by itself. If all of them stand apart, they are spaced.
      const single = p.parts.length > 4 && p.parts.filter((t) => t.text.length === 1).length > p.parts.length * 0.7;
      const apart = single ? Math.max(0, usual(p.gaps.slice(1))) : 0;
      p.text = p.parts.reduce((all, t, i) => all + (p.gaps[i] > apart + 0.12 && !all.endsWith(" ") && !t.text.startsWith(" ") ? " " : "") + t.text, "");
      const key = (t) => [t.font.name, t.font.weight, t.font.italic, half ? Math.round(t.size * 2) / 2 : round(t.size), t.color].join("|");
      // The dots in a contents don't count.
      const first = most(p.parts, key, (t) => 0.01 + (t.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0))[0].value;
      const is = p.parts.find((t) => key(t) === first);
      p.key = first;
      p.text = p.text.trim();
      p.letters = p.text.replace(/\s/g, "").length;
      p.mark = p.parts.map((t) => t.mark).find(Boolean);
      p.size = Number(first.split("|")[3]);
      p.weight = is.font.weight;
      p.color = is.color;
      const spacing = apart || is.letterSpacing;
      p.look = clean({ font: words(is.font.name), size: p.size, bold: is.font.weight === 700 || undefined, weight: is.font.weight === 400 || is.font.weight === 700 ? undefined : is.font.weight, italic: is.font.italic || undefined, color: is.color, letterSpacing: Math.abs(spacing) >= 0.015 ? round(spacing, 2) : undefined });
    }
    // The number of a heading stands apart from it.
    const [a, b] = out;
    if (out.length === 2 && a.key === b.key && /^(?:\d+|[A-Z])(?:\.\d+)*\.?$/.test(a.text)) return [{ ...b, x: a.x, text: `${a.text} ${b.text}`, letters: a.letters + b.letters, apart: b.x - a.x }];
    return out;
  });
}
const upper = (list) => list.length > 0 && list.every((p) => p.text === p.text.toUpperCase()) && list.some((p) => /\p{L}{2}/u.test(p.text));

// ── Shapes ──

const thickness = (s) => (s.straight ? s.lineWidth : Math.min(s.right - s.x, s.bottom - s.y));
const isLine = (s) => (s.straight || (s.square && s.fill)) && thickness(s) < 2.5 && Math.max(s.right - s.x, s.bottom - s.y) > 4;
const lies = (s) => s.right - s.x > s.bottom - s.y;

/** Lines that go on from one another, such as those under the cells of a row, as one. */
function linesOf(shapes) {
  const out = [];
  const all = shapes.filter(isLine).map((s) => ({ x: s.x, y: s.y, right: s.right, bottom: s.bottom, flat: lies(s), color: s.stroke ?? s.fill, width: round(thickness(s), 2), dashed: s.dashed }));
  for (const l of all.sort((a, b) => (a.flat ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y))) {
    const before = out.findLast((o) => o.flat === l.flat && o.color === l.color && (l.flat ? near(o.y, l.y, 0.6) && l.x - o.right < 2 : near(o.x, l.x, 0.6) && l.y - o.bottom < 2));
    if (before) {
      before.right = Math.max(before.right, l.right);
      before.bottom = Math.max(before.bottom, l.bottom);
    } else out.push(l);
  }
  return out;
}

/** Things that touch, or have less than `gap` between them, in one group each. */
function together(list, gap, same = () => true) {
  const groups = [];
  for (const s of list.length > 1500 ? [] : list) {
    const touching = groups.filter((g) => g.items.some((o) => same(o, s) && s.x <= o.right + gap && o.x <= s.right + gap && s.y <= o.bottom + gap && o.y <= s.bottom + gap));
    const group = { items: [s, ...touching.flatMap((g) => g.items)] };
    for (const g of touching) groups.splice(groups.indexOf(g), 1);
    groups.push(group);
  }
  return groups.map(({ items }) => ({ items, x: Math.min(...items.map((i) => i.x)), y: Math.min(...items.map((i) => i.y)), right: Math.max(...items.map((i) => i.right)), bottom: Math.max(...items.map((i) => i.bottom)) }));
}

/** How a colour looks on white paper, when it is see-through. */
const onPaper = (hex, opacity = 1) => hex && `#${hex.match(/\w\w/g).map((c) => Math.round(255 + (parseInt(c, 16) - 255) * opacity).toString(16).padStart(2, "0")).join("")}`;
const place = (s) => ({ x: mm(s.x), y: mm(s.y), width: mm(s.right - s.x), height: mm(s.bottom - s.y) });
const whole = (s, page) => s.right - s.x > page.width * 0.95 && s.bottom - s.y > page.height * 0.95;
const paper = (s, page) => whole(s, page) && s.fill === "#ffffff";

// ── The look ──

function readLook(pdf, save) {
  const half = /word/i.test(pdf.madeWith?.replace(/\0/g, "") ?? "");
  const pages = pdf.pages.map((p, i) => ({ ...p, n: i, shapes: p.shapes.filter((s) => !paper(s, p)), pieces: piecesOf(p, half) }));
  const lettersOn = (p) => p.pieces.reduce((n, x) => n + x.letters, 0);
  if (pages.every((p) => lettersOn(p) < 40 && (p.hidden || p.images.some((i) => (i.right - i.x) * (i.bottom - i.y) > 0.6 * p.width * p.height)))) throw new Problem("The pages in this PDF are pictures, so there is nothing in it to measure. Ask for the file that it was made from, or go by eye.");
  if (pages.every((p) => !lettersOn(p))) throw new Problem("There is no text in this PDF that can be read. Ask for the file that it was made from, or go by eye.");
  const notCarried = [];

  const first = pages[0];
  // A cover has little text, and is larger or more colourful than the pages after it.
  const largest = (p) => Math.max(0, ...p.pieces.map((x) => x.size));
  const isLarge = (s) => (s.right - s.x) * (s.bottom - s.y) > 0.2 * first.width * first.height;
  const isCover = lettersOn(first) < 900 && (pages.length === 1 || largest(first) > 1.2 * usual(pages.slice(1).map(largest)) || [...first.shapes, ...first.images].some(isLarge)) && largest(first) >= 16;
  const body = pages.length > 1 && isCover ? pages.slice(1) : pages;
  const often = Math.max(2, Math.ceil(body.length * 0.4));
  const pageOf = body[body.length >> 1];
  const { width, height } = pageOf;

  // Headers and footers: what is marked as one, or says the same in the same place on many pages.
  // From the edge of the page inwards, and no further than the first line that doesn't: the text of
  // the report starts there, and must not end up in what this prints.
  const same = (text) => text.replace(/\d+/g, "#");
  const edges = body.map((page) => {
    const rows = Object.values(Object.groupBy(page.pieces, (p) => p.row));
    const repeats = (p) => body.filter((o) => o.pieces.some((q) => near(q.y, p.y) && same(q.text) === same(p.text) && (near(q.x, p.x) || near(q.right, p.right) || near(q.x + q.right, p.x + p.right, 3)))).length >= often;
    const from = (list, mark, zone) => {
      const end = list.findIndex((row) => !row.some((p) => p.mark === mark || (zone(p) && p.size < 14 && (body.length === 1 ? p.size < 10 && p.letters < 60 : repeats(p)))));
      return list.slice(0, end < 0 ? 0 : end).flat();
    };
    const found = { header: from(rows, "/Header", (p) => p.y < page.height * 0.15), footer: from(rows.toReversed(), "/Footer", (p) => p.y > page.height * 0.87) };
    page.text = page.pieces.filter((p) => !found.header.includes(p) && !found.footer.includes(p));
    return found;
  });

  // The contents: lines that end with a number, one under the other.
  const isEntry = (p) => /(?:^|[\s.…_])\d{1,3}$/.test(p.text);
  const contentsPage = body.slice(0, 8).find((page) => {
    const ends = page.text.filter(isEntry);
    const edge = most(ends, (p) => Math.round(p.right / 3))[0];
    const list = ends.filter((p) => near(p.right, edge.value * 3, 4));
    const numbers = list.map((p) => Number(/\d+$/.exec(p.text)[0]));
    return list.length >= 4 && list.length > new Set(page.text.map((p) => p.row)).size * 0.5 && numbers.every((n, i) => !i || n >= numbers[i - 1]);
  });
  const reading = body.filter((p) => p !== contentsPage && p.text.length);
  const text = reading.flatMap((p) => p.text);
  const about = text.length ? text : first.pieces;

  // Margins, from where text begins and ends.
  const lefts = most(about, (p) => Math.round(p.x), (p) => p.letters);
  const heavy = lefts.reduce((n, l) => n + l.weight, 0);
  const left = Math.min(...lefts.filter((l) => l.weight > heavy * 0.04).map((l) => l.value), width / 2);
  const right = [...about.map((p) => p.right)].sort((a, b) => a - b)[Math.floor(about.length * 0.98)] ?? width;
  const wide = right - left;
  const top = Math.min(...reading.map((p) => Math.min(...p.text.map((t) => t.y - t.size * 0.8))));
  const bottom = Math.max(...reading.map((p) => Math.max(...p.text.map((t) => t.y + t.size * 0.25))));

  // What is behind the text on each page
  for (const page of reading) {
    const fills = page.shapes.filter((s) => (s.fill || s.gradient) && !isLine(s) && !whole(s, page) && s.right - s.x > 2 && s.bottom - s.y > 1.5);
    page.boxes = together(fills, 0.8, (a, b) => a.fill === b.fill && a.opacity === b.opacity).map((b) => ({ ...b, fill: onPaper(b.items[0].fill ?? b.items[0].gradient?.[0], b.items[0].opacity), pieces: [] })).filter((b) => b.fill);
    page.lines = linesOf(page.shapes);
    for (const p of page.text) {
      p.page = page;
      const [mx, my] = [(p.x + p.right) / 2, p.y - p.size * 0.3];
      p.box = page.boxes.filter((b) => mx > b.x && mx < b.right && my > b.y && my < b.bottom).sort((a, b) => (a.right - a.x) * (a.bottom - a.y) - (b.right - b.x) * (b.bottom - b.y))[0];
      if (p.box?.fill === "#ffffff") p.box = undefined;
      p.box?.pieces.push(p);
    }
  }

  // Most of the text
  const mainKey = most(text.filter((p) => !p.box), (p) => p.key, (p) => p.letters)[0]?.value ?? most(about, (p) => p.key, (p) => p.letters)[0].value;
  const main = about.find((p) => p.key === mainKey);
  const column = most(text.filter((p) => p.key === mainKey), (p) => Math.round(p.x / 2), (p) => p.letters)[0]?.value * 2;
  const steps = reading.flatMap((page) => {
    const list = page.text;
    const is = (p) => p.key === mainKey && near(p.x, column, 2);
    return list.slice(1).map((p, i) => ({ by: p.y - list[i].y, line: list[i], both: is(p) && is(list[i]) })).filter((s) => s.both).filter((s) => s.by > main.size * 0.9 && s.by < main.size * 4);
  });
  const pitch = most(steps.filter((s) => s.by < main.size * 2.4), (s) => Math.round(s.by * 2) / 2)[0]?.value;
  const line = pitch && usual(steps.map((s) => s.by).filter((by) => near(by, pitch, 0.6)));
  const gaps = steps.filter((s) => line && s.by > line + 1.5);
  const gap = most(gaps, (s) => Math.round(s.by))[0];
  const full = steps.filter((s) => line && near(s.by, line, 0.6)).map((s) => s.line);
  const edge = Math.max(...full.map((p) => p.right));
  const styles = { text: clean({ ...main.look, lineHeight: line ? round(line / main.size, 2) : undefined, after: gap ? round(usual(gaps.map((s) => s.by).filter((by) => near(by, gap.value, 1))) - line) : undefined, justify: full.length > 5 ? full.filter((p) => near(p.right, edge, 1.5)).length > full.length * 0.7 || undefined : undefined }) };

  // Tables: rows with things beside each other, that start at the same places.
  const rowsOf = (page) => Object.values(Object.groupBy(page.text, (p) => p.row)).filter((r) => r.length > 1);
  const tables = reading.flatMap((page) => {
    const groups = [];
    for (const r of rowsOf(page)) {
      const g = groups.at(-1);
      if (g && g.at(-1).some((p, i) => i && r.some((q) => near(p.x, q.x, 2))) && r[0].y - g.at(-1)[0].y < 90) g.push(r);
      else groups.push([r]);
    }
    return groups.filter((g) => g.length > 2).map((rows) => ({ page, rows }));
  });
  const inTable = new Set(tables.flatMap((t) => t.rows.flat()));
  const cells = tables.flatMap((t) => t.rows.slice(1).flat());
  const plain = most(cells, (p) => p.key, (p) => p.letters)[0]?.value;
  const heads = tables.map(({ rows: [head] }) => head).filter((h) => h[0].box || h[0].key !== plain);
  const headKey = most(heads, (h) => `${h[0].key}|${h[0].box?.fill}`)[0]?.value;
  const head = heads.find((h) => `${h[0].key}|${h[0].box?.fill}` === headKey);
  const area = tables.map(({ page, rows }) => ({ page, y: rows[0][0].y - 25, bottom: rows.at(-1)[0].y + 40 }));
  const tableLines = area.flatMap(({ page, y, bottom: end }) => page.lines.filter((l) => l.y > y && l.bottom < end));
  const lineOf = (flat) => {
    const list = tableLines.filter((l) => l.flat === flat && (flat ? l.right - l.x > wide * 0.3 : l.bottom - l.y > 8));
    const color = most(list, (l) => l.color)[0];
    return color?.weight >= tables.length * 2 ? { color: color.value, width: round(usual(list.filter((l) => l.color === color.value).map((l) => l.width))) } : undefined;
  };
  const [across, upright] = [lineOf(true), lineOf(false)];
  const stripe = most(cells.filter((p) => p.box && p.box.fill !== head?.[0].box?.fill && p.box.right - p.box.x > wide * 0.5), (p) => p.box.fill)[0];
  const cell = cells.find((p) => p.key === plain);
  const rowSteps = tables.flatMap(({ rows }) => rows.slice(2).map((r, i) => r[0].y - rows[i + 1][0].y)).filter((by) => by > 0);

  // Headings: they stand alone, are short, and are larger or heavier than the text.
  const mono = (p) => /mono|courier|consol|menlo|code/i.test(p.look.font ?? "");
  const alone = Object.values(Object.groupBy(text, (p) => `${p.page.n} ${p.row}`)).filter((r) => r.length === 1).flat();
  const titles = alone.filter((p) => p.key !== mainKey && !inTable.has(p) && !p.box && !mono(p) && p.letters < 90 && p.x < left + 60 && (p.size > main.size + 0.6 || (p.weight > main.weight && p.size >= main.size - 0.1) || /^\/H\d$/.test(p.mark ?? "")));
  const levels = most(titles, (p) => p.key).map(({ value }) => titles.filter((p) => p.key === value));
  const marked = (l) => Number(/^\/H(\d)$/.exec(most(l, (p) => p.mark)[0]?.value ?? "")?.[1] ?? 9);
  levels.sort((a, b) => marked(a) - marked(b) || b[0].size - a[0].size || b[0].weight - a[0].weight);
  const underTitles = new Set();
  for (const [i, list] of levels.slice(0, 4).entries()) {
    const spaces = list.map((p) => {
      const at = p.page.text.indexOf(p);
      const [before, after] = [p.page.text[at - 1], p.page.text[at + 1]];
      return { before: before && p.y - before.y - p.size * 1.25, after: after && after.y - p.y - after.size * (line ? line / main.size : 1.4) };
    });
    const typical = (key) => { const l = spaces.map((s) => s[key]).filter((n) => n !== undefined); return l.length ? Math.max(0, Math.round(usual(l))) : undefined; };
    const under = list.map((p) => [...p.page.lines.filter((l) => l.flat), ...p.page.boxes.filter((b) => b.bottom - b.y < 7).map((b) => ({ ...b, color: b.fill, width: b.bottom - b.y }))].find((l) => l.y > p.y && l.y < p.y + p.size + 6 && l.right - l.x > 18 && near(l.x, p.x, 4)));
    for (const l of under) if (l) underTitles.add(Math.round(l.y));
    const number = most(list, (p) => /^(?:\d+|[A-Z])(?:\.\d+)*\.?(?= )/.exec(p.text)?.[0].replace(/\d+/g, "1"))[0];
    styles[`h${i + 1}`] = clean({
      ...list[0].look, used: list.length, uppercase: upper(list) || undefined,
      number: number?.weight > list.length / 2 ? number.value : undefined, numberWidth: number && list[0].apart ? mm(list[0].apart) : undefined,
      before: typical("before"), after: typical("after"),
      newPage: list.length > 1 && list.every((p) => p.page.text[0] === p) ? true : undefined,
      line: under.filter(Boolean).length > list.length / 2 ? (({ color, width: thick, x, right: end }) => clean({ color, width: round(thick), length: end - x < wide * 0.6 ? mm(end - x) : undefined }))(under.find(Boolean)) : undefined,
    });
  }
  const code = most(text.filter(mono), (p) => p.key, (p) => p.letters)[0];
  if (code) {
    const p = text.find((x) => x.key === code.value);
    styles.code = clean({ ...p.look, background: p.box?.fill });
  }
  const known = new Set([mainKey, code?.value, ...levels.slice(0, 4).map((l) => l[0].key)]);
  const others = most(text.filter((p) => !known.has(p.key) && !inTable.has(p)), (p) => p.key, (p) => p.letters).slice(0, 8);

  // Boxes around text, with or without a line beside it
  const notes = reading.flatMap((page) => page.boxes.filter((b) => b.right - b.x > wide * 0.5 && b.pieces.length && !b.pieces.some((p) => inTable.has(p) || mono(p)) && b.pieces.reduce((n, p) => n + p.letters, 0) > 30).map((b) => {
    const beside = [...page.boxes, ...page.lines].find((l) => l !== b && l.right - l.x < 12 && l.bottom - l.y > (b.bottom - b.y) * 0.8 && l.y < b.bottom && l.bottom > b.y && near(l.x, b.x, 6));
    return { background: b.fill, lineBeside: beside ? { color: beside.fill ?? beside.color, width: round(beside.right - beside.x) } : undefined };
  }));

  // The words for how serious a finding is
  const severities = {};
  for (const [name, is] of Object.entries(SEVERITIES)) {
    const seen = text.filter((p) => is.test(p.text.toLowerCase())).map((p) => ({ background: p.box && p.box.right - p.box.x < wide * 0.45 ? p.box.fill : undefined, text: p.color })).filter((s) => s.background || s.text !== main.color);
    const usual = most(seen, (s) => JSON.stringify(s), (s) => (s.background ? 3 : 1))[0];
    if (usual) severities[name] = JSON.parse(usual.value);
  }
  const apart = new Set(Object.values(severities).map((s) => JSON.stringify(s))).size > 1;

  // ── What is the same on every page ──

  const files = new Map();
  const picture = (i, where) => {
    const key = i.image.from;
    if (!files.has(key)) {
      if (files.size >= PICTURES) return undefined;
      const { ext, ...made } = save(i.image, i.colour?.match(/\w\w/g).map((h) => parseInt(h, 16))) ?? {};
      if (!(made.width > 2 && made.height > 2) && !made.note) return undefined;
      files.set(key, { file: ext ? `picture-${files.size + 1}.${ext}` : undefined, ...made, where: new Set() });
    }
    const p = files.get(key);
    p.where.add(where);
    if (!(p.shown?.width > mm(i.right - i.x))) p.shown = { width: mm(i.right - i.x), height: mm(i.bottom - i.y) };
    return p.file ?? "not saved";
  };
  /** Shapes that aren't boxes, as drawings of their own: a logo is often drawn, and not a picture. */
  const drawings = (shapes, page, where) => {
    const drawn = shapes.filter((s) => s.d && (s.fill || s.gradient || s.stroke));
    const large = (s) => s.right - s.x > page.width * 0.5 || s.bottom - s.y > page.height * 0.5;
    const parts = shapes.filter((s) => !large(s) && !s.straight && (s.d || drawn.some((o) => !large(o) && s.x <= o.right + 1 && o.x <= s.right + 1 && s.y <= o.bottom + 1 && o.y <= s.bottom + 1)));
    const groups = [...drawn.filter(large).map((s) => ({ ...s, items: [s] })), ...together(parts, 6).filter((g) => g.items.some((s) => s.d))].filter((g) => g.right - g.x > 8 && g.bottom - g.y > 4);
    return groups.map((g) => {
      const n = (v) => Number(v.toFixed(2));
      const box = clean({ shape: "drawing", gradient: g.items.find((s) => s.gradient)?.gradient, ...place(g) });
      const paths = shapes.filter((s) => g.items.includes(s)).map((s) => `<path d="${s.d ?? `M${n(s.x)} ${n(s.y)}H${n(s.right)}V${n(s.bottom)}H${n(s.x)}Z`}" fill="${s.fill ?? s.gradient?.[0] ?? "none"}"${s.evenOdd ? ' fill-rule="evenodd"' : ""}${s.stroke ? ` stroke="${s.stroke}" stroke-width="${n(s.lineWidth)}"` : ""}${s.opacity ? ` opacity="${n(s.opacity)}"` : ""}/>`).join("");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(g.x)} ${n(g.y)} ${n(g.right - g.x)} ${n(g.bottom - g.y)}">${paths}</svg>`;
      if (!files.has(paths)) {
        if (files.size >= PICTURES || svg.length > 2_000_000) return { box, items: g.items };
        files.set(paths, { file: `picture-${files.size + 1}.svg`, bytes: Buffer.from(svg), where: new Set(), shown: { width: box.width, height: box.height } });
      }
      files.get(paths).where.add(where);
      return { box: { ...box, picture: files.get(paths).file }, items: g.items };
    });
  };
  /** The shapes and pictures of a part of a page, with their places. */
  const drawnOn = (page, shapes, images, where) => {
    const made = drawings(shapes, page, where);
    const used = new Set(made.flatMap((m) => m.items));
    const rest = shapes.filter((s) => !used.has(s));
    const boxes = together(rest.filter((s) => !isLine(s) && s.right - s.x > 2 && s.bottom - s.y > 2), 0.8, (a, b) => a.fill === b.fill && a.fill && !a.stroke && !b.stroke && (near(a.x, b.x) && near(a.right, b.right) || near(a.y, b.y) && near(a.bottom, b.bottom)));
    return [
      ...boxes.map((b) => clean({ shape: b.items[0].square ? "rect" : "drawing", fill: b.items[0].fill, gradient: b.items[0].gradient, opacity: round(b.items[0].opacity, 2), line: b.items[0].stroke && { color: b.items[0].stroke, width: round(b.items[0].lineWidth) }, ...place(b) })),
      ...linesOf(rest).map((l) => clean({ shape: "line", color: l.color, thickness: l.width, x: mm(l.x), y: mm(l.y), ...(l.flat ? { width: mm(l.right - l.x) } : { height: mm(l.bottom - l.y) }) })),
      ...made.map((m) => m.box),
      ...images.map((i) => ({ picture: picture(i, where), ...place(i) })).filter((i) => i.picture),
    ].slice(0, 40);
  };

  const spot = (s) => [s.x, s.y, s.right, s.bottom].map((n) => Math.round(n / 2)).join() + (s.image ? s.image.from : `${s.fill}${s.gradient}${s.stroke}`);
  const counts = most(body.flatMap((p) => [...new Set([...p.shapes, ...p.images].map(spot))]), (k) => k);
  const everywhere = new Set(counts.filter((c) => c.weight >= often).map((c) => c.value));
  const isEverywhere = (s) => everywhere.has(spot(s));
  const [headEnd, footStart] = [Math.min(top, height * 0.25), Math.max(bottom, height * 0.8)];
  const usualPage = [...body].sort((a, b) => [...b.shapes, ...b.images].filter(isEverywhere).length - [...a.shapes, ...a.images].filter(isEverywhere).length)[0];
  const fixed = (list, where) => list.filter((s) => (body.length === 1 ? where !== "page" : isEverywhere(s)) && (where === "header" ? s.bottom <= headEnd : where === "footer" ? s.y >= footStart : s.bottom > headEnd && s.y < footStart && !(s.bottom - s.y < 7 && underTitles.has(Math.round(s.y)))));

  let firstNumber;
  const bar = (which) => {
    const found = edges.flatMap((e, i) => e[which].map((p) => ({ ...p, n: body[i].n })));
    const slot = (p) => (near(p.right, right, 8) && !near(p.x, left, 8) ? "right" : near(p.x, left, 8) ? "left" : near((p.x + p.right) / 2, width / 2, 20) ? "center" : p.x < width / 3 ? "left" : p.right > (width * 2) / 3 ? "right" : "center");
    const lines = new Map();
    for (const p of found) {
      const key = [...lines.keys()].find((y) => near(y, p.y, 2)) ?? p.y;
      const row = lines.get(key) ?? lines.set(key, {}).get(key);
      (row[slot(p)] ??= []).push(p);
    }
    const say = (list) => {
      const kinds = most(list, (p) => same(p.text));
      const mostly = list.filter((p) => same(p.text) === kinds[0].value);
      if (kinds[0].weight < Math.min(often, body.length)) return "[changes from page to page]";
      if (kinds.length > 1 && kinds[0].weight < list.length * 0.8) {
        const [even, odd] = [0, 1].map((k) => new Set(list.filter((p) => p.n % 2 === k).map((p) => same(p.text))));
        if (even.size === 1 && odd.size === 1) notCarried.push("Other headers or footers on even pages.");
        else return "[changes from page to page]";
      }
      let k = -1;
      return words(mostly[0].text.replace(/\d+/g, (now) => {
        k++;
        const values = mostly.map((p) => ({ n: p.n, v: Number(p.text.match(/\d+/g)[k]) }));
        const off = values[0].v - values[0].n;
        if (values.every((x) => x.v - x.n === off) && (values.length > 1 || off === 1 || off === 0) && off >= 0 && off < 3) {
          firstNumber ??= isCover ? off + 1 : off;
          return "{page}";
        }
        return values.every((x) => x.v === values[0].v) && Math.abs(values[0].v - pdf.total) < 2 ? "{pages}" : now;
      }));
    };
    const list = [...lines].sort((a, b) => a[0] - b[0]).map(([, row]) => clean(Object.fromEntries(Object.entries(row).map(([k, l]) => [k, say(l)]))));
    const [shapes, images] = [fixed(usualPage.shapes, which), fixed(usualPage.images, which)];
    const rule = linesOf(shapes).find((l) => l.flat && l.right - l.x > wide * 0.5);
    const look = found.length ? found.find((p) => p.key === most(found, (x) => x.key, (x) => x.letters)[0].value).look : undefined;
    return clean({ lines: list, look, rule: rule && clean({ color: rule.color, width: round(rule.width), y: mm(rule.y) }), drawings: drawnOn(usualPage, shapes.filter((s) => !rule || !isLine(s)), images, which) });
  };
  // A cover by itself says nothing about the pages after it.
  const only = isCover && pages.length === 1;
  const [header, footer] = only ? [] : [bar("header"), bar("footer")];
  const cover = isCover ? clean({
    background: first.shapes.filter((s) => whole(s, first)).at(-1)?.fill,
    texts: first.pieces.slice(0, 40).map((p) => ({ text: words(p.text), look: clean({ ...p.look, uppercase: upper([p]) || undefined }), x: mm(p.x), y: mm(p.y - p.size * 0.8), right: mm(p.right) })),
    drawings: drawnOn(first, first.shapes.filter((s) => !whole(s, first)), first.images, "cover"),
  }) : "none found";

  // ── The rest ──

  const slanted = pages.flatMap((p) => p.texts).filter((t) => t.size > 30 && Math.abs(t.end - t.y) > 0.2 * Math.abs(t.right - t.x));
  const pictureCount = body.flatMap((p) => p.images).filter((i) => !isEverywhere(i)).length;
  const sizes = new Set(pages.map((p) => p.width > p.height));
  if (sizes.size > 1) notCarried.push("Pages that lie down among pages that stand.");
  const beside = text.filter((p) => p.key === mainKey && p.x > left + wide * 0.45 && !inTable.has(p)).reduce((n, p) => n + p.letters, 0);
  if (beside > 0.25 * text.filter((p) => p.key === mainKey).reduce((n, p) => n + p.letters, 0)) notCarried.push("Text in columns.");
  if (pdf.scripts) notCarried.push("Scripts. They weren't run.");
  const [w, h] = [Math.min(width, height), Math.max(width, height)];
  const size = Object.entries({ A4: [595, 842], A5: [420, 595], A3: [842, 1191], Letter: [612, 792], Legal: [612, 1008] }).find(([, [a, b]]) => near(a, w, 4) && near(b, h, 4))?.[0];
  const drawnColours = pages.flatMap((p) => p.shapes.filter((s) => s.fill && s.fill !== "#ffffff").map((s) => ({ color: s.fill, much: Math.sqrt((s.right - s.x) * (s.bottom - s.y)) })));
  const names = most(pages.flatMap((p) => p.texts), (t) => t.font.name, (t) => t.text.length).map((f) => words(f.value));
  const look = clean({
    page: clean({ size: size ?? `${mm(width)} × ${mm(height)} mm`, orientation: width > height ? "landscape" : "portrait", margins: reading.length && !only ? { top: mm(top), right: mm(width - right), bottom: mm(height - bottom), left: mm(left) } : undefined, firstNumber, pages: pdf.total }),
    colors: clean({ shapes: most(drawnColours, (c) => c.color, (c) => c.much).slice(0, 8).map((c) => c.value), text: most(pages.flatMap((p) => p.pieces), (p) => p.color, (p) => p.letters).slice(0, 8).map((c) => c.value), note: pdf.print ? "Some are made for print, so these are near and not exact. Ask for the ones for screens." : undefined }),
    fonts: { named: names.filter(Boolean), withoutName: names.includes("") || undefined },
    styles,
    others: others.map(({ value, weight }) => { const list = text.filter((p) => p.key === value); return clean({ letters: weight, look: { ...list[0].look, uppercase: upper(list) || undefined }, behind: most(list, (p) => p.box?.fill)[0]?.value }); }),
    header,
    footer,
    onEveryPage: only ? undefined : drawnOn(usualPage, fixed(usualPage.shapes, "page"), fixed(usualPage.images, "page"), "page"),
    cover,
    contents: contentsPage ? { depth: Math.min(4, most(contentsPage.text.filter((p) => p.x < width / 2 && /\p{L}{2}/u.test(p.text)), (p) => p.key).filter((k) => k.weight > 1).length || 1), leaders: contentsPage.text.some((p) => /\.{4,}|(?:\. ){4,}|…{2,}/.test(p.text)) || contentsPage.shapes.filter((s) => s.dashed).length > 3 ? "dots" : "none", look: contentsPage.text.find(isEntry)?.look } : "none",
    tables: tables.length ? clean({
      found: tables.length,
      nearest: upright ? "grid" : stripe?.weight > 2 ? "striped" : across ? "lines" : "minimal",
      header: head && clean({ background: head[0].box?.fill, text: head[0].color, bold: head[0].weight >= 600 || undefined, size: head[0].size, uppercase: upper(head) || undefined }),
      stripe: stripe?.weight > 2 ? stripe.value : undefined,
      lines: clean({ across, upright }),
      text: cell?.look,
      cellPadding: clean({ side: head?.[0].box ? mm(Math.max(0, head[0].x - head[0].box.x)) : undefined, top: rowSteps.length && cell ? mm(Math.max(0, (Math.min(...rowSteps) - cell.size * 1.3) / 2)) : undefined }),
    }) : undefined,
    boxes: most(notes, (b) => JSON.stringify(clean(b))).slice(0, 5).map((b) => ({ used: b.weight, ...JSON.parse(b.value) })),
    severities: apart ? Object.fromEntries(Object.entries(severities).map(([k, v]) => [k, clean(v)])) : undefined,
    watermark: slanted.length ? { size: round(slanted[0].size, 0), color: slanted[0].color } : undefined,
    picturesInTheText: pictureCount ? `${pictureCount}, not saved` : undefined,
    notRead: pdf.total > pages.length ? `The last ${pdf.total - pages.length} pages. The first ${pages.length} say enough.` : undefined,
    notCarried: [...new Set(notCarried)],
  });
  if (only) for (const key of ["styles", "others", "contents", "tables", "boxes", "severities", "picturesInTheText"]) delete look[key];
  return { look, pictures: [...files.values()] };
}

run("read-pdf.mjs <report.pdf> <folder>", (bytes) => {
  try {
    const pdf = openPdf(bytes);
    return readLook(pdf, pdf.save);
  } catch (e) {
    // Something that isn't what a PDF has in that place.
    throw e instanceof Problem ? e : new Problem("This PDF is damaged. Save it again from the program it was made with.", { cause: e });
  }
});
