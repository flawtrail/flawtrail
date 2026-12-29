// What is known about one element of a report on its pages, and what the page that shows it and
// an editor say to each other. It is plain data with limits: made in the page, shown there or
// in an editor, and given to an agent. Everybody who gets it from somewhere else checks it.

/** Says whether something is what it should be, and nothing more than that. */
export type Check<T> = (v: unknown) => v is T;
export type Checked<C> = C extends Check<infer T> ? T : never;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const text = (max = 400): Check<string> => (v): v is string => typeof v === "string" && v.length <= max;
export const number: Check<number> = (v): v is number => typeof v === "number" && Number.isFinite(v);
export const whole: Check<number> = (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e9;
export const flag: Check<boolean> = (v): v is boolean => typeof v === "boolean";
export const oneOf = <const T extends string>(...list: T[]): Check<T> => (v): v is T => list.includes(v as T);
export const orNull = <T>(check: Check<T>): Check<T | null> => (v): v is T | null => v === null || check(v);
export const list = <T>(check: Check<T>, max = 100): Check<T[]> => (v): v is T[] => Array.isArray(v) && v.length <= max && v.every(check);
export const shape = <S extends Record<string, Check<any>>>(parts: S): Check<{ [K in keyof S]: Checked<S[K]> }> => {
  const names = Object.keys(parts);
  return (v): v is { [K in keyof S]: Checked<S[K]> } => isObject(v) && Object.keys(v).length === names.length && names.every((n) => Object.hasOwn(v, n) && parts[n]!(v[n]));
};
const either = <A, B>(a: Check<A>, b: Check<B>): Check<A | B> => (v): v is A | B => a(v) || b(v);

/** In the theme's folder, as its author sees it. */
export const isSource = shape({ file: text(200), line: whole, column: whole });
/** Another element, for going there. */
export const isLink = shape({ ref: text(4000), name: text(200) });
const isSides = shape({ top: number, right: number, bottom: number, left: number });

/** All in CSS pixels of the paper, whatever the size it is shown at. */
export const isLayout = shape({
  width: number,
  height: number,
  /** From the top left corner of the page. */
  left: number,
  top: number,
  margin: isSides,
  border: isSides,
  padding: isSides,
  display: text(60),
  position: text(20),
  /** As the browser has it, or null when it isn't a kind of layout with gaps. */
  gap: orNull(text(60)),
  /** From its bottom edge to where the page's text has to end. Other things can stand there. */
  below: orNull(number),
  /** How tall the part of the page for text is. */
  area: orNull(number),
  /** What stays empty at the end of the page, below the last thing on it. */
  unused: orNull(number),
});

/** Something the paginator did, in words. */
export const isReason = shape({
  kind: oneOf("moved", "split", "repeated", "break", "start", "fits", "smaller", "over", "margin", "unknown"),
  title: text(200),
  text: text(1200),
  /** What it happened to, when that is another element. */
  by: orNull(isLink),
  /** The page break in the theme that did it. */
  source: orNull(isSource),
  /** How tall it is and how much room was left, in CSS pixels. */
  needs: orNull(number),
  room: orNull(number),
  /** The part in it that decided. With room for that part, the rest could have gone on on the next page. */
  part: orNull(shape({ link: isLink, needs: number, room: number })),
});

export const isRule = shape({
  selector: text(400),
  /** The theme's file, or null for Flawtrail's own CSS. */
  source: orNull(isSource),
  own: flag,
  /** `@media print` and others around it. */
  around: list(text(200), 8),
  /** The element it was inherited from. */
  from: orNull(isLink),
  /** Of ::before and others. */
  part: orNull(text(40)),
  declarations: list(shape({ name: text(80), value: text(400), important: flag, /** Another rule won. */ lost: flag }), 80),
});
export const isStyles = shape({
  rules: list(isRule, 60),
  /** What came out, for what the rules above set. */
  computed: list(shape({ name: text(80), value: text(400) }), 80),
  /** How many rules didn't fit in here. */
  more: whole,
});

export interface Value {
  name: string;
  /** `list` and `object` have `items`. */
  kind: "text" | "number" | "yes or no" | "nothing" | "list" | "object";
  text: string;
  items: Value[];
  /** How many of its items were left out. */
  more: number;
}
const isValueAt = (deep: number): Check<Value> =>
  shape({ name: text(120), kind: oneOf("text", "number", "yes or no", "nothing", "list", "object"), text: text(400), items: (v): v is Value[] => (deep ? list(isValueAt(deep - 1), 40)(v) : Array.isArray(v) && !v.length), more: whole }) as Check<Value>;
export const isValue = isValueAt(4);
export const isData = shape({
  /** The component it belongs to, with what that was given. */
  component: orNull(shape({ name: text(80), label: text(120), props: list(isValue, 40) })),
  /** What the expressions on it read. */
  values: list(isValue, 40),
  /** The v-for around it, the outermost first. */
  loops: list(shape({ n: whole, of: whole, names: list(isValue, 4) }), 12),
});

export const isInspection = shape({
  /** What it is asked for with. */
  ref: text(4000),
  name: text(200),
  /** Its tag, with the classes. */
  tag: text(400),
  /** What it says, cut. */
  text: text(200),
  /** Written in the theme, or drawn by Flawtrail itself. */
  origin: oneOf("theme", "built-in"),
  /** Its own place in the theme, or for a built-in element that of the nearest one around it. */
  source: orNull(isSource),
  near: orNull(isLink),
  /** From the outermost to itself. */
  path: list(shape({ ref: text(4000), name: text(200), component: flag }), 60),
  /** From 1. Null where there are no pages. */
  page: orNull(whole),
  pages: whole,
  /** A block that was cut has a part on each of these pages. */
  parts: list(whole, 400),
  /** Which one it is of all that the same line of the theme drew, from 1. */
  instance: shape({ n: whole, of: whole }),
  layout: isLayout,
  reasons: list(isReason, 8),
  styles: isStyles,
  data: isData,
});

export type Source = Checked<typeof isSource>;
export type Link = Checked<typeof isLink>;
export type Sides = Checked<typeof isSides>;
export type Layout = Checked<typeof isLayout>;
export type Reason = Checked<typeof isReason>;
export type Rule = Checked<typeof isRule>;
export type Styles = Checked<typeof isStyles>;
export type Data = Checked<typeof isData>;
export type Inspection = Checked<typeof isInspection>;

// --- pages that nobody looks at -----------------------------------------------------

/** What the kit asks the pages in a browser of its own (page/inspector/headless.ts). */
export interface Pages {
  /** One of those that fit, and how many do. By its ref, by a line of the theme, or by a CSS selector and what it says. */
  element: (by: Wanted) => { of: number; found: Inspection | null };
  page: (n: number) => PageLayout | null;
  /** Why each page begins where it does. */
  starts: () => PageStart[];
  /** Every block of the text, for comparing. A block that was cut is there once for each part. */
  blocks: () => PlacedBlock[];
  /** What these refs from an earlier version of the theme are in this one. Null when it isn't there any more. */
  now: (refs: string[], before: unknown) => (string | null)[];
  /** Where a picture of it has to be taken, in the browser's own pixels. Without an element, of the page. */
  place: (n: number, ref: string | null) => { x: number; y: number; width: number; height: number } | null;
}
export interface Wanted {
  ref?: string;
  file?: string;
  line?: number;
  selector?: string;
  text?: string;
  page?: number;
  /** From 1. */
  nth?: number;
}
/** What stands in the text of a page, without what is in it. */
export interface Block {
  ref: string;
  name: string;
  text: string;
  source: Source | null;
  /** From the top of the text area, in CSS pixels of the paper. */
  top: number;
  height: number;
  reasons: Reason[];
}
export type PlacedBlock = Omit<Block, "reasons"> & { page: number };
export interface PageLayout {
  page: number;
  pages: number;
  kind: string;
  /** Of the paper, and of its text area. */
  width: number;
  height: number;
  area: number | null;
  unused: number | null;
  blocks: Block[];
  /** How many blocks didn't fit in here. */
  more: number;
}
export interface PageStart {
  page: number;
  kind: string;
  /** What it begins with. */
  first: Link | null;
  source: Source | null;
  reason: Reason | null;
  /** What stayed empty on the page before it. */
  left: number | null;
}

// --- what is said ------------------------------------------------------------------

/** From a page about itself: to the editor it is in, and to its own server. */
export const isState = shape({
  say: oneOf("state"),
  inspecting: flag,
  selected: orNull(isInspection),
  /** What was selected and isn't there any more. */
  gone: orNull(text(200)),
  /** A person pointed at it, somebody asked for its line, or the pages are new. */
  because: oneOf("person", "line", "pages"),
});
/** What a page is asked for. */
export const isRequest = either(
  either(shape({ say: oneOf("inspect"), on: flag }), shape({ say: oneOf("line"), file: text(200), line: whole })),
  either(shape({ say: oneOf("pick"), ref: text(4000) }), either(shape({ say: oneOf("instance", "part"), by: oneOf("next", "previous") }), shape({ say: oneOf("clear") }))),
);
export type State = Checked<typeof isState>;
export type Request = Checked<typeof isRequest>;

/** From an editor to the inspector in its panel. Without a name there is no preview. */
export const isShown = shape({ say: oneOf("show"), name: orNull(text(200)), state: isState });
/** From there back: what the page is asked for, or something for the editor itself. */
export const isWish = either(isRequest, either(shape({ say: oneOf("ready") }), shape({ say: oneOf("open"), source: isSource })));
export type Shown = Checked<typeof isShown>;
export type Wish = Checked<typeof isWish>;

/** A page of `dev`, to its own server: what it shows and what is selected in it. */
export const isOpenPage = shape({
  view: oneOf("report", "components"),
  report: shape({ sample: text(10), stage: text(20), lang: text(20) }),
  /** Of the theme on it. */
  version: text(40),
  state: isState,
});
/** From that server to a program of the same user (`mcp`). */
export const isPreview = shape({
  /** Of the last theme that works. */
  version: text(40),
  /** In an editor like VS Code, and not in a browser. */
  inEditor: flag,
  pages: list(shape({ id: text(32), /** Null when it hasn't said anything yet. */ page: orNull(isOpenPage), /** How many seconds ago somebody selected something. */ ago: whole }), 20),
});
export type OpenPage = Checked<typeof isOpenPage>;
export type Preview = Checked<typeof isPreview>;

export const NOTHING: State = { say: "state", inspecting: false, selected: null, gone: null, because: "pages" };

/** As it is copied and opened: `components/chart.vue:3:5`. */
export const placeOf = ({ file, line, column }: Source): string => `${file}:${line}:${column}`;

const PER_MM = 96 / 25.4;
/** `63.4`, and `82` for what is a whole number. */
export const inMm = (px: number): string => String(Math.round((px / PER_MM) * 10) / 10);
export const inPx = (px: number): string => String(Math.round(px * 10) / 10);
