import { likeText } from "./search";

// Which versions somebody asks for, nginx>=1.3.9<1.25.4, and whether what a scanner wrote is one of them: 1.25.4, 9.6p1,
// 2.4.x, 1.25.4-r2. There are three answers. When a scanner says too little, nobody can tell, and that isn't a no.

export type Sign = "<" | "<=" | ">" | ">=" | "=";
export interface Bound {
  sign: Sign;
  version: string;
}
/** All of these have to fit. */
export type Bounds = readonly Bound[];
export interface SoftwareAsked {
  product: string;
  bounds: Bound[];
  /** Ends with a question mark: those where nobody can tell, because the version isn't known or says too little. */
  unsure: boolean;
}

/** Whether a value of the filter says something about the version. Everything else is a part of a name. */
export const asksVersion = (value: string): boolean => /[<>=]|\?$/.test(value);
/** nginx>=1.3.9<1.25.4, nginx<1.25.4? or nginx?. Null when it can't be read, as while somebody is still writing. */
export function readSoftware(value: string): SoftwareAsked | null {
  const [, product = "", said = "", unsure] = /^([^<>=]*?)\s*([<>=].*?)?\s*(\?)?$/s.exec(value.trim()) ?? [];
  const bounds = [...said.matchAll(/([<>]=?|=)([^<>=]*)/g)].map((m) => ({ sign: m[1] as Sign, version: m[2]!.trim() }));
  return product && (bounds.length || unsure) && bounds.every((b) => parse(b.version)) ? { product, bounds, unsure: !!unsure } : null;
}
export const writeSoftware = ({ product, bounds, unsure }: { product: string; bounds: Bounds; unsure?: boolean }): string => `${product}${bounds.map((b) => b.sign + b.version).join("")}${unsure ? "?" : ""}`;

/** Whether this is what somebody asked for. Some sources write the version behind the product: "nginx 1.18.0", "Debian 13". */
export function softwareFits(asked: SoftwareAsked, { product, version }: { product: string; version: string }): boolean {
  if (!likeText(asked.product, product)) return false;
  const fits = versionFits(version || (/[\s/_]v?(\d.*)$/s.exec(product)?.[1] ?? ""), asked.bounds);
  return asked.unsure ? fits === "unsure" : fits === "yes";
}

/** Whether a value of the filter means this: versions of a product, or a part of what it is called with its version, "nginx 1.2*". */
export function softwareIs(value: string, s: { product: string; version: string }): boolean {
  if (!asksVersion(value)) return likeText(value, [s.product, s.version].filter(Boolean).join(" "));
  const asked = readSoftware(value);
  return !!asked && softwareFits(asked, s);
}

export type Fits = "yes" | "no" | "unsure";
/** Whether a version is within these bounds. */
export function versionFits(version: string, bounds: Bounds): Fits {
  const v = parse(version);
  if (!v) return "unsure";
  const all = bounds.map((b) => fitsOne(v, b));
  return all.includes("no") ? "no" : all.includes("unsure") ? "unsure" : "yes";
}

interface Version {
  numbers: number[];
  /** 2.4.x: one of several. */
  open: boolean;
  /** 1.1.1k comes after 1.1.1. */
  letter: string;
  /** 1.26.0-rc1 comes before 1.26.0. */
  early: readonly [stage: number, number: number] | null;
  /** Which make of the same version it is: the p1 of 9.6p1, the -1~deb12u2 of Debian, the _202 of Java. */
  make: (number | string)[];
}
const STAGES = [/^(?:dev|snapshot|nightly)$/, /^a(?:lpha)?$/, /^b(?:eta)?$/, /^(?:m|milestone|pre|preview|ea)$/, /^(?:rc|cr)$/];

function parse(said: string): Version | null {
  // MariaDB says 5.5.5 first, for programs that only know MySQL.
  const text = said.trim().toLowerCase().replace(/^5\.5\.5-(?=.*mariadb)/, "");
  // "3.X - 4.X" and "7.0 or later" are several versions.
  if (/\d[\w.]*\s+(?:-|–|to|or)\s/.test(text)) return null;
  const m = /(?:^|[\s/_])(?:\d+:)?v?(\d{1,15}(?:\.\d{1,15})*)(\.[x*](?![a-z\d]))?(.*)$/s.exec(text);
  if (!m) return null;
  const [numbers, open] = [m[1]!.split(".").map(Number), !!m[2]];
  if (open) return { numbers, open, letter: "", early: null, make: [] };
  let rest = m[3]!;
  const stage = /^[-._~+ ]?(dev|snapshot|nightly|alpha|beta|milestone|preview|pre|ea|rc|cr|[abm](?=\d))(?![a-z])[-. ]?(\d{0,15})/.exec(rest);
  if (stage) rest = rest.slice(stage[0].length);
  const letter = stage ? "" : (/^[a-z]{1,2}(?![a-z\d])/.exec(rest)?.[0] ?? "");
  return {
    numbers, open, letter,
    early: stage && [STAGES.findIndex((s) => s.test(stage[1]!)), Number(stage[2])],
    make: (rest.slice(letter.length).match(/\d{1,15}|[a-z]+/g) ?? []).map((t) => (/\d/.test(t) ? Number(t) : t)),
  };
}

type Side = -1 | 0 | 1;
const side = (a: number | string, b: number | string): Side => (a < b ? -1 : a > b ? 1 : 0);
/** Which side of another version it is on: the earliest it can be, and the latest. 1.25 can be on both sides of 1.25.4. */
function beside(v: Version, than: Version): [Side, Side] {
  for (let i = 0; i < Math.max(v.numbers.length, than.numbers.length); i++) {
    const [mine, other] = [v.numbers[i], than.numbers[i] ?? 0];
    if (mine === undefined) return [than.numbers.slice(i).some(Boolean) ? -1 : 0, 1];
    if (mine !== other) return [side(mine, other), side(mine, other)];
  }
  if (v.open) return [0, 1];
  const NOW = [STAGES.length, 0] as const;
  const [[stage, n], [otherStage, otherN]] = [v.early ?? NOW, than.early ?? NOW];
  const known = side(v.letter, than.letter) || side(stage, otherStage) || side(n, otherN);
  if (known) return [known, known];
  // Only when somebody asks for one make of it: 1.25.3-r2 is 1.25.3.
  for (const [i, other] of than.make.entries()) {
    const mine = v.make[i];
    if (mine === undefined || (mine !== other && (typeof mine === "string" || typeof other === "string"))) return [-1, 1];
    if (mine !== other) return [side(mine, other), side(mine, other)];
  }
  return [0, 0];
}

const SAYS: Record<Sign, (at: Side) => boolean> = { "<": (at) => at < 0, "<=": (at) => at <= 0, ">": (at) => at > 0, ">=": (at) => at >= 0, "=": (at) => at === 0 };
function fitsOne(v: Version, { sign, version }: Bound): Fits {
  const than = parse(version);
  if (!than) return "unsure";
  if (than.open) {
    // All of 2.4 is from 2.4 to before 2.5.
    const [first, next] = [{ ...than, open: false }, { ...than, open: false, numbers: [...than.numbers.slice(0, -1), than.numbers.at(-1)! + 1] }];
    const [from, before] = [answer(v, ">=", first), answer(v, "<", next)];
    if (sign === "=") return from === "no" || before === "no" ? "no" : from === "yes" && before === "yes" ? "yes" : "unsure";
    return sign === "<=" ? before : sign === ">" ? answer(v, ">=", next) : answer(v, sign, first);
  }
  return answer(v, sign, than);
}
function answer(v: Version, sign: Sign, than: Version): Fits {
  const [first, last] = beside(v, than);
  const says = ([-1, 0, 1] as const).filter((at) => at >= first && at <= last).map(SAYS[sign]);
  return says.every(Boolean) ? "yes" : says.some(Boolean) ? "unsure" : "no";
}

// ── As an advisory writes it ──

const V = String.raw`(v?\d[\w.*+~:]*(?:-(?!\d+\.\d)[\w.+~]+)*)`;
const [LOW, HIGH] = [String.raw`(?:earlier|older|below|prior|lower|before|under|eldre|tidligere|lavere)`, String.raw`(?:later|newer|above|higher|up|nyere|senere|høyere)`];
const UP_TO = String.raw`(?:up to(?: and including)?|through|thru|to|til(?: og med)?|opptil|–|-(?= |\d+\.\d))`;
const BEFORE = String.raw`(?:(?:up )?to,? but not including|before|prior to|earlier than|older than|lower than|below|under|until|før|eldre enn|lavere enn)`;
const FROM = String.raw`(?:from|since|starting (?:with|from|in)|fra(?: og med)?|siden)`;
const FORMS: [RegExp, (a: string, b: string) => Bound[]][] = (
  [
    [`${FROM}? ?${V} ?${BEFORE} ?${V}`, (a, b) => [{ sign: ">=", version: a }, { sign: "<", version: b }]],
    [`${FROM}? ?${V} ?${UP_TO} ?${V}`, (a, b) => [{ sign: ">=", version: a }, { sign: "<=", version: b }]],
    [`${BEFORE} ${V}`, (a) => [{ sign: "<", version: a }]],
    [`${UP_TO} ${V}|${V},? (?:and|or|og|eller) (?:all )?${LOW}(?: versions?| versjoner)?`, (a) => [{ sign: "<=", version: a }]],
    [`${FROM} ${V}|${V},? (?:and|or|og|eller) (?:all )?${HIGH}(?: versions?| versjoner)?`, (a) => [{ sign: ">=", version: a }]],
    [`(?:after|newer than|later than|above|etter|nyere enn) ${V}`, (a) => [{ sign: ">", version: a }]],
    [V, (a) => [{ sign: "=", version: a }]],
  ] as [string, (a: string, b: string) => Bound[]][]
).map(([form, bounds]) => [new RegExp(`^(?:${form})$`, "i"), bounds]);

/**
 * The versions that a text names, as an advisory writes them: "1.3.9 - 1.25.3", ">= 1.3.9, < 1.25.4", "9.7 and earlier". Each is
 * one range, and all of them count. None when nothing is written. Null when a part of it can't be read.
 */
export function readRanges(text: string): Bound[][] | null {
  const out: Bound[][] = [];
  const parts = text.replace(/[≤⩽]/g, "<=").replace(/[≥⩾]/g, ">=").replace(/\s+/g, " ").split(/[,;](?! ?(?:and|or|og|eller|but) )| (?:and|og) (?=v?\d|[<>=])/i);
  for (const part of parts) {
    const said = part.trim().replace(/^(?:all )?(?:versions?|versjone?r?|alle versjoner) (?=\S)/i, "");
    if (!said) continue;
    const signs = /^(?:(?:[<>]=?|=) ?[^<>= ]+ ?)+$/.test(said) ? [...said.matchAll(/([<>]=?|=) ?([^<>= ]+)/g)].map((m) => ({ sign: m[1] as Sign, version: m[2]! })) : null;
    const form = signs ? null : FORMS.flatMap(([re, bounds]) => { const m = re.exec(said); return m ? [bounds(...(m.slice(1).filter(Boolean) as [string, string]))] : []; })[0];
    const bounds = signs ?? form;
    if (!bounds || !bounds.every((b) => parse(b.version))) return null;
    const last = out.at(-1);
    // ">= 1.3.9, < 1.25.4" is one range with a comma in it.
    if (signs && last?.length === 1 && last[0]!.sign.startsWith(">") && bounds.length === 1 && bounds[0]!.sign.startsWith("<")) last.push(...bounds);
    else out.push(bounds);
  }
  return out;
}
/** So that readRanges reads the same: "1.3.9 - 1.25.3, < 1.20.2". */
export const writeRanges = (ranges: readonly Bounds[]): string =>
  ranges.map((r) => (r.length === 2 && r[0]!.sign === ">=" && r[1]!.sign === "<=" ? `${r[0]!.version} - ${r[1]!.version}` : r.map((b) => (b.sign === "=" ? b.version : `${b.sign} ${b.version}`)).join(" "))).join(", ");
