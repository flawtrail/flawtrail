import { placeOf, type Inspection, type Link, type PageLayout, type PageStart, type Reason, type Rule, type Sides, type Source, type Value } from "../inspection";

// What an agent reads: the same as in the inspector, shorter, in millimetres of the paper, and
// never longer than it can take in at once.

/** An element's short name for an agent, such as "e7": what it is asked for with takes hundreds of letters. */
export type Hand = (link: Link) => string;

export const mm = (px: number): number => Math.round(((px * 25.4) / 96) * 10) / 10;
const px = (n: number): number => Math.round(n * 10) / 10;
/** One number when all sides are the same. */
function sides({ top, right, bottom, left }: Sides): number | Record<string, number> {
  const all = { top: mm(top), right: mm(right), bottom: mm(bottom), left: mm(left) };
  return new Set(Object.values(all)).size === 1 ? all.top : all;
}
const at = (s: Source | null): string | undefined => (s ? placeOf(s) : undefined);
/** Nothing, for what isn't worth saying. */
const orNot = <T>(v: T, keep: unknown): T | undefined => (keep ? v : undefined);

export function ofReason(r: Reason, hand: Hand) {
  const numbers = (needs: number, room: number, decided: boolean) => ({ needed_mm: mm(needs), had_mm: mm(room), too_much_mm: orNot(mm(needs - room), decided && needs > room) });
  return {
    what: r.title,
    why: r.text,
    ...(r.needs !== null && r.room !== null && numbers(r.needs, r.room, !r.part)),
    because_of: r.by ? { element: hand(r.by), name: r.by.name } : undefined,
    decided_by_its_part: r.part ? { element: hand(r.part.link), name: r.part.link.name, ...numbers(r.part.needs, r.part.room, true) } : undefined,
    page_break_at: at(r.source),
  };
}

function ofValue({ kind, text, items, more }: Value): unknown {
  const rest = more ? `${more} more left out` : "";
  if (kind === "list") return items.length || !more ? [...items.map(ofValue), ...(rest ? [rest] : [])] : text;
  if (kind === "object") return items.length || !more ? { ...Object.fromEntries(items.map((i) => [i.name, ofValue(i)])), ...(rest && { "…": rest }) } : text;
  return kind === "number" ? Number(text) : kind === "yes or no" ? text === "yes" : kind === "nothing" ? null : text;
}
const ofValues = (all: Value[]) => orNot(Object.fromEntries(all.map((v) => [v.name, ofValue(v)])), all.length);

const ofRule = (r: Rule, hand: Hand) => ({
  selector: r.selector,
  at: at(r.source),
  inside: orNot(r.around, r.around.length),
  inherited_from: r.from ? { element: hand(r.from), name: r.from.name } : undefined,
  sets: r.declarations.map((d) => `${d.name}: ${d.value}${d.important ? " !important" : ""}${d.lost ? " (overridden)" : ""}`),
});

export function ofInspection(i: Inspection, hand: Hand) {
  const l = i.layout;
  const { component, values, loops } = i.data;
  const own = i.styles.rules.filter((r) => r.own);
  return {
    element: hand(i),
    name: i.name,
    tag: i.tag,
    says: orNot(i.text, i.text),
    written_at: i.origin === "theme" ? at(i.source) : undefined,
    drawn_by_flawtrail: orNot({ nearest_in_the_theme: i.near ? { element: hand(i.near), name: i.near.name, written_at: at(i.source) } : (at(i.source) ?? "nothing") }, i.origin === "built-in"),
    inside: i.path.slice(0, -1).map((p) => ({ element: hand(p), name: p.name, component: orNot(true, p.component) })),
    of_this_line: orNot(`${i.instance.n} of ${i.instance.of}`, i.instance.of > 1),
    page: i.page ?? undefined,
    pages: orNot(i.pages, i.page),
    also_on_pages: orNot(i.parts.filter((p) => p !== i.page), i.parts.length > 1),
    pagination: i.reasons.map((r) => ofReason(r, hand)),
    layout: {
      size_mm: { width: mm(l.width), height: mm(l.height) },
      size_px: { width: px(l.width), height: px(l.height) },
      on_page_mm: orNot({ left: mm(l.left), top: mm(l.top) }, i.page),
      margin_mm: sides(l.margin),
      border_mm: sides(l.border),
      padding_mm: sides(l.padding),
      display: l.display,
      position: orNot(l.position, l.position !== "static"),
      gap: l.gap ?? undefined,
      below_it_to_the_end_of_the_text_area_mm: l.below === null ? undefined : mm(l.below),
      empty_at_the_end_of_the_page_mm: l.unused === null ? undefined : mm(l.unused),
      text_area_height_mm: l.area === null ? undefined : mm(l.area),
    },
    css: {
      rules_of_the_theme: own.map((r) => ofRule(r, hand)),
      rules_of_flawtrail: i.styles.rules.filter((r) => !r.own).map((r) => ofRule(r, hand)),
      computed: Object.fromEntries(i.styles.computed.map((c) => [c.name, c.value])),
      rules_left_out: orNot(i.styles.more, i.styles.more),
    },
    data: {
      component: component ? { name: component.name, label: component.label, properties: ofValues(component.props) } : undefined,
      read_on_this_tag: ofValues(values),
      loops: orNot(loops.map((o) => ({ turn: `${o.n} of ${o.of}`, ...ofValues(o.names) })), loops.length),
    },
  };
}
export type Answer = ReturnType<typeof ofInspection>;

export function ofPage(p: PageLayout, hand: Hand) {
  return {
    page: p.page,
    pages: p.pages,
    kind: p.kind,
    paper_mm: { width: mm(p.width), height: mm(p.height) },
    text_area_height_mm: p.area === null ? undefined : mm(p.area),
    empty_at_the_end_of_the_page_mm: p.unused === null ? undefined : mm(p.unused),
    blocks: p.blocks.map((b) => {
      const why = b.reasons.filter((r) => r.kind !== "fits").map((r) => ofReason(r, hand));
      return { element: orNot(hand({ ref: b.ref, name: b.name }), b.ref), name: b.name, says: orNot(b.text, b.text), written_at: at(b.source), top_mm: mm(b.top), height_mm: mm(b.height), pagination: orNot(why, why.length) };
    }),
    blocks_left_out: orNot(p.more, p.more),
  };
}

export const ofStart = (s: PageStart, hand: Hand) => ({
  page: s.page,
  kind: s.kind,
  begins_with: s.first ? { element: hand(s.first), name: s.first.name, written_at: at(s.source) } : undefined,
  pagination: s.reason ? ofReason(s.reason, hand) : undefined,
  empty_at_the_end_of_the_page_before_mm: s.left === null ? undefined : mm(s.left),
});

// --- what somebody's own report says --------------------------------------------------

/** What it says is in these quotes, also when there are some in it. */
const quiet = (s: string): string => s.replace(/“.*”/s, "“…”");
const quietValue = (v: Value): Value => ({ ...v, text: "left out", kind: "text", items: [], more: 0 });

/** Without a word of the report: where it is and why, and the theme's own part of it. */
export function withoutTexts(i: Inspection): Inspection {
  const { component, values, loops } = i.data;
  return {
    ...i,
    text: "",
    reasons: i.reasons.map((r) => ({ ...r, title: quiet(r.title), text: quiet(r.text) })),
    data: { component: component && { ...component, props: component.props.map(quietValue) }, values: values.map(quietValue), loops: loops.map((l) => ({ ...l, names: l.names.map(quietValue) })) },
  };
}

// --- not too long --------------------------------------------------------------------

/** About 6,000 tokens. */
export const LONGEST = 20_000;

const show = (v: unknown): string => JSON.stringify(v).replace(/[\u202a-\u202e\u2066-\u2069]/g, "");

/** An answer as text. When it is too long, `less` takes things out one after the other, and the answer says which. */
export function asText<T extends object>(answer: T, less: [what: string, without: (a: T) => T][] = []): string {
  let now = answer;
  const gone: string[] = [];
  for (const [what, without] of less) {
    if (show(now).length <= LONGEST) break;
    const next = without(now);
    if (show(next).length < show(now).length) gone.push(what);
    now = next;
  }
  const said = show(gone.length ? { ...now, left_out_because_it_was_too_long: gone } : now);
  if (said.length > LONGEST * 2) throw new Error("This answer is too long.");
  return said;
}

/** What can go from what is known about one element, the least useful first. */
export const lessOf = <T extends { selected: Answer }>(): [string, (a: T) => T][] => {
  const change = (f: (a: Answer) => Answer) => (a: T): T => ({ ...a, selected: f(a.selected) });
  return [
    ["Flawtrail's own CSS", change((a) => ({ ...a, css: { ...a.css, rules_of_flawtrail: [] } }))],
    ["what the tag reads", change((a) => ({ ...a, data: { ...a.data, read_on_this_tag: undefined } }))],
    ["the loops", change((a) => ({ ...a, data: { ...a.data, loops: undefined } }))],
    ["the computed CSS", change((a) => ({ ...a, css: { ...a.css, computed: {} } }))],
    ["the properties of the component", change((a) => ({ ...a, data: {  component: a.data.component && { ...a.data.component, properties: undefined }, read_on_this_tag: undefined, loops: undefined } }))],
    ["all but the first ten rules of the theme", change((a) => ({ ...a, css: { ...a.css, rules_of_the_theme: a.css.rules_of_the_theme.slice(0, 10).map((r) => ({ ...r, sets: r.sets.slice(0, 20) })) } }))],
    ["all but the ten nearest elements around it", change((a) => ({ ...a, inside: a.inside.slice(-10) }))],
  ];
};
/** Only so many of a list. */
export function shorter<T>(all: T[], most: number): { some: T[]; more: number } {
  let some = all.slice(0, most);
  while (some.length > 1 && show(some).length > LONGEST * 0.8) some = some.slice(0, Math.ceil(some.length * 0.8));
  return { some, more: all.length - some.length };
}
