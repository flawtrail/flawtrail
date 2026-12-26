// Draws the sea on the cover of the Fathom theme:  node packages/core/scripts/fathom-chart.ts
//
// A sea floor is made up from a few slopes and some noise, and cut at five depths, one per
// severity. What comes out are the outlines, as paths, and places for the findings at each
// depth. The same numbers go in, so the same chart comes out.
import { writeFileSync } from "node:fs";

/** A tenth of a millimetre is one unit. */
const W = 1940;
const H = 2230;
/** One square of the grid that is measured. */
const CELL = 10;
type Point = [number, number];

// --- the sea floor -----------------------------------------------------------------

const hash = (x: number, y: number) => {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 97;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2 ** 32;
};
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [smooth(x - i), smooth(y - j)];
  const row = (k: number) => hash(i, k) * (1 - u) + hash(i + 1, k) * u;
  return (row(j) * (1 - v) + row(j + 1) * v) * 2 - 1;
}
const rough = (x: number, y: number) => [1, 2, 4].reduce((sum, f) => sum + noise((x * f) / 420 + f * 7, (y * f) / 420 + f * 3) / f ** 1.15, 0);
/** A hollow, or a hill when it is negative: how deep, where, how long and wide, and turned how far. */
const hollow = (x: number, y: number, deep: number, cx: number, cy: number, long: number, wide: number, turn: number) => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [u, v] = [((x - cx) * c + (y - cy) * s) / long, ((y - cy) * c - (x - cx) * s) / wide];
  return deep * Math.exp(-(u * u + v * v));
};
/** 0 is the shore. Every step further down is one severity. */
function depth(x: number, y: number) {
  const slope = (x * 0.42 + y - 1130) / 360;
  return (
    Math.max(-3, Math.min(slope, 1.5)) +
    hollow(x, y, 3.3, 1230, 1560, 760, 330, -0.42) +
    hollow(x, y, 1.5, 1560, 1330, 330, 260, -0.3) +
    hollow(x, y, -2.3, 330, 2010, 250, 130, -0.5) +
    hollow(x, y, -1.6, 1840, 880, 170, 110, 0.4) +
    rough(x, y) * 0.62
  );
}

// --- its outlines ------------------------------------------------------------------

const cols = W / CELL + 1;
const rows = H / CELL + 1;
const at = (i: number, j: number) => depth(i * CELL, j * CELL);
const floor = Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (_, i) => at(i, j)));

/** The lines at one depth, end to end. Outside the chart counts as land, so that they close. */
function outlines(level: number, closed: boolean): Point[][] {
  const value = (i: number, j: number) => (i < 0 || j < 0 || i >= cols || j >= rows ? (closed ? -99 : NaN) : floor[j]![i]! - level);
  const place = (i: number, j: number): Point => [Math.min(Math.max(i, 0), cols - 1) * CELL, Math.min(Math.max(j, 0), rows - 1) * CELL];
  const next = new Map<string, Point[]>();
  const key = (p: Point) => p.map((n) => n.toFixed(2)).join();
  for (let j = -1; j < rows; j++) {
    for (let i = -1; i < cols; i++) {
      const corners: [number, number][] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const v = corners.map(([a, b]) => value(a, b));
      if (v.some(Number.isNaN)) continue;
      const crossings: { p: Point; down: boolean }[] = [];
      for (let k = 0; k < 4; k++) {
        const [a, b] = [v[k]!, v[(k + 1) % 4]!];
        if (a > 0 === b > 0) continue;
        const t = Math.abs(a) > 90 || Math.abs(b) > 90 ? (a > 0 ? 0 : 1) : a / (a - b);
        const [p, q] = [place(...corners[k]!), place(...corners[(k + 1) % 4]!)];
        crossings.push({ p: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], down: b > 0 });
      }
      // Deep water always on the same side, so that the ends meet.
      const starts = crossings.filter((c) => !c.down);
      const ends = crossings.filter((c) => c.down);
      starts.forEach((s, n) => key(s.p) !== key(ends[n]!.p) && next.set(key(s.p), [...(next.get(key(s.p)) ?? []), s.p, ends[n]!.p]));
    }
  }
  const lines: Point[][] = [];
  const isEnd = new Set([...next.values()].flatMap((v) => v.filter((_, i) => i % 2)).map(key));
  const take = (from: string) => {
    const v = next.get(from);
    if (!v) return null;
    const [p, q] = v.splice(0, 2) as [Point, Point];
    if (!v.length) next.delete(from);
    return [p, q] as const;
  };
  const follow = (from: string) => {
    let step = take(from);
    if (!step) return;
    const line: Point[] = [step[0]];
    while (step) {
      line.push(step[1]);
      step = take(key(step[1]));
    }
    lines.push(line);
  };
  for (const k of [...next.keys()]) if (!isEnd.has(k)) follow(k);
  for (const k of [...next.keys()]) while (next.has(k)) follow(k);
  return lines;
}

const length = (line: Point[]) => line.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]), 0);
const onEdge = ([x, y]: Point) => x <= 0 || y <= 0 || x >= W || y >= H;

/** Fewer points, evenly apart, but every corner of the chart stays where it is. */
function thin(line: Point[], every: number): Point[] {
  const out: Point[] = [line[0]!];
  let gone = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    gone += Math.hypot(b[0] - a[0], b[1] - a[1]);
    const corner = onEdge(b) && (!onEdge(line[i + 1] ?? b) || !onEdge(a) || (b[0] % W === 0 && b[1] % H === 0));
    if (gone >= every || corner || i === line.length - 1) {
      out.push(b);
      gone = 0;
    }
  }
  return out;
}

/** A path with round bends, in whole units from the point before. */
function path(line: Point[], closed: boolean): string {
  const pts = thin(line, 46).map(([x, y]): Point => [Math.round(x), Math.round(y)]);
  if (pts.length < 3) return "";
  let [x, y] = pts[0]!;
  let d = `M${x} ${y}`;
  const n = (v: number, first = false) => (v < 0 || first ? `${v}` : ` ${v}`);
  const to = (cmd: string, ...p: Point[]) => {
    d += cmd + p.map(([a, b], i) => n(a - x, i === 0) + n(b - y)).join("");
    [x, y] = p.at(-1)!;
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, q] = [pts[i]!, pts[i + 1]!];
    if (onEdge(p)) to("l", p);
    else to("q", p, onEdge(q) || i === pts.length - 2 ? q : [Math.round((p[0] + q[0]) / 2), Math.round((p[1] + q[1]) / 2)]);
  }
  return closed ? `${d}z` : d;
}

const LEVELS = ["info", "low", "medium", "high", "critical"] as const;
const areas = LEVELS.map((_, i) => outlines(i, true).filter((l) => length(l) > 160).map((l) => path(l, true)).join(""));
const lines = LEVELS.flatMap((_, i) => [i + 1 / 3, i + 2 / 3]).concat(5, 5.4).map((level) => outlines(level, false).filter((l) => length(l) > 260).map((l) => path(l, false)).join("")).join("");
const land = [-0.6, -1.2, -1.8].map((level) => outlines(level, false).filter((l) => length(l) > 300).map((l) => path(l, false)).join("")).join("");

// --- where the findings go -----------------------------------------------------------

/** The severity at a depth, 0 to 4. Below the last line it stays critical. */
const bandAt = (x: number, y: number) => Math.min(Math.floor(depth(x, y)), 4);
/** How far it is to the next line of another severity, looking around. */
function room(x: number, y: number, band: number) {
  for (let r = 10; r <= 120; r += 10) {
    for (let a = 0; a < 16; a++) {
      const [u, v] = [x + r * Math.cos((a * Math.PI) / 8), y + r * Math.sin((a * Math.PI) / 8)];
      if (u < 40 || v < 40 || u > W - 90 || v > H - 40 || bandAt(u, v) !== band) return r;
    }
  }
  return 120;
}
/** A page is narrower than the chart: this much may be cut off on each side. */
const CUT = 190;
/** Where the title is, and what is written on the water (see theme-fathom.ts). */
const TAKEN: [number, number, number, number][] = [[0, 0, 1330, 860], [970, 630, 1370, 740], [1490, 2070, 1650, 2150], [1000, 2040, 1270, 2130], [1640, 1500, 1800, 1650], [1080, 1640, 1330, 1800]];
/** The first of each depth, chosen by hand: most reports have only a few. */
const FIRST: Record<(typeof LEVELS)[number], Point[]> = {
  info: [[1620, 580], [400, 940]],
  low: [[1360, 920], [300, 1520]],
  medium: [[700, 1380], [1430, 1030]],
  high: [[740, 1770], [1130, 1290]],
  critical: [[1010, 1490], [1640, 1290]],
};
/** Where an attack path ends, at the depth of the whole path. */
const ENDS: typeof FIRST = {
  info: [[640, 900], [1500, 620], [1560, 760]],
  low: [[700, 1130], [1640, 1960], [260, 1820]],
  medium: [[640, 1960], [1180, 1080], [1620, 1780]],
  high: [[1000, 1870], [1440, 1130], [1500, 1700]],
  critical: [[1480, 1380], [930, 1730], [1700, 1390]],
};

const slots = Object.fromEntries(
  LEVELS.map((level, band) => {
    const free: { p: Point; room: number }[] = [];
    for (let y = 60; y < H - 60; y += 20) {
      for (let x = CUT + 30; x < W - CUT - 120; x += 20) {
        if (bandAt(x, y) !== band) continue;
        // The number stands to the right of the dot and a little below it.
        if (TAKEN.some(([a, b, c, d]) => x + 130 > a && x - 20 < c && y + 60 > b && y - 20 < d)) continue;
        const r = room(x, y, band);
        if (r >= 40) free.push({ p: [x, y], room: r });
      }
    }
    const chosen: Point[] = [...FIRST[level]];
    const apart = (p: Point) => Math.min(600, ...[...chosen, ...ENDS[level]].map((q) => Math.hypot((p[0] - q[0]) * 0.8, p[1] - q[1])));
    while (chosen.length < 16) {
      const best = free.map((f) => ({ ...f, apart: apart(f.p) })).filter((f) => f.apart >= 95).sort((a, b) => b.apart + b.room * 2 - (a.apart + a.room * 2))[0];
      if (!best) break;
      chosen.push(best.p);
    }
    return [level, chosen];
  }),
);

for (const [name, list] of [["FIRST", FIRST], ["ENDS", ENDS]] as const) {
  LEVELS.forEach((level, band) => list[level].forEach(([x, y]) => bandAt(x, y) !== band && console.warn(`${name}: ${x}, ${y} isn't ${level} but ${LEVELS[bandAt(x, y)] ?? "land"}`)));
}

const perDepth = Math.min(...LEVELS.map((l) => slots[l]!.length));
const js = (v: unknown) => JSON.stringify(v).replaceAll('"', "'");
const file = `// Made by scripts/fathom-chart.ts. Change that, not this.

/** The size of the chart, in tenths of a millimetre. */
export const CHART = { width: ${W}, height: ${H} } as const;

/** The water at each depth and everything below it, least severe first. */
export const AREAS = ${JSON.stringify(Object.fromEntries(LEVELS.map((l, i) => [l, areas[i]])), null, 2)} as const;

/** The lines between them, and those on land. */
export const DEPTH_LINES = "${lines}";
export const LAND_LINES = "${land}";

/** How many findings of one severity have a place on the chart. */
export const PER_DEPTH = ${perDepth};
/** Those places, and the ends of attack paths, as the templates read them. */
export const SLOTS = "${js(Object.fromEntries(LEVELS.map((l) => [l, slots[l]!.slice(0, perDepth)])))}";
export const ENDS = "${js(ENDS)}";
`;
writeFileSync(new URL("../src/theme-fathom-chart.ts", import.meta.url), file);
console.log(`${(file.length / 1024).toFixed(1)} KB, ${perDepth} places at each depth`);
