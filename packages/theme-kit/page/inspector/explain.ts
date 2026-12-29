import type { Decision, Moved, Overrun, PageKind } from "@flawtrail/renderer";
import { inMm, type Link, type Reason, type Source } from "../../src/inspection";
import { called, idOf, isComponent, linkTo, partsOf, sheetOf, sourceOf, wordsIn, words, writtenAt, type Surface } from "./find";

// Why something is on its page, in words. All of it comes from what the paginator said when it
// decided (PageTrace). Where it said nothing there is nothing to tell, and that is said too:
// where things came to stand is never a reason.

const mm = (px: number): string => `${inMm(px)} mm`;
/** With as many places as it takes to see that one is more than the other. */
function needed({ needs, room }: Overrun): string {
  if (inMm(needs) !== inMm(room) || needs === room) return `needed ${mm(needs)} and ${mm(room)} remained`;
  const exact = (px: number) => `${((px * 25.4) / 96).toFixed(2)} mm`;
  return `needed ${exact(needs)} and ${exact(room)} remained`;
}
const upper = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const reason = (kind: Reason["kind"], title: string, text: string, more: { by?: Link | null; source?: Source | null; over?: Overrun; part?: Reason["part"] } = {}): Reason => ({
  kind,
  title,
  text: text.slice(0, 1200),
  by: more.by ?? null,
  source: more.source ?? null,
  needs: more.over?.needs ?? null,
  room: more.over?.room ?? null,
  part: more.part ?? null,
});

/** What isn't a heading has data-keep. */
const isKept = (el: Element | null | undefined): boolean => !!el?.hasAttribute("data-keep") && !/^H[1-6]$/.test(el.tagName);
/** Why it goes to the next page together with something. */
const together = (el: Element | null | undefined): string => (isKept(el) ? "data-keep keeps it with what follows it" : "a heading stays with what follows it");

/** Why it wasn't cut. `inner` is the part of it that went past the end. */
function whyWhole({ whole, inner: part }: Moved & { did: "move" }, el: Element | null, inner: string, on: Surface): string {
  switch (whole) {
    case "heading":
      return isKept(el) ? "It has data-keep, so it is never cut." : "A heading is never cut.";
    case "figure":
      return "A picture stays together with its caption.";
    case "rule":
      return "A line is never cut.";
    case "picture":
      return "A picture is never cut.";
    case "component":
      return el && isComponent(el) && sourceOf(el, on)?.file.startsWith("components/") ? "A component is never cut, unless its outermost element has data-flow." : "This component is never cut.";
    case "entry":
      return "An entry of the contents is never cut.";
    case "marked":
      return "It has data-atom, so it is never cut.";
    case "edge":
      return "The page was full where it begins.";
    case "table":
      return el?.tagName === "TABLE" ? "A table is only cut in an element with the class sk-table-wrap." : "This table is never cut.";
    case "facts":
      return "The facts of a finding stay together as long as they need less than half a page.";
    case "row":
      return `Only one row would have stayed, and a row doesn't stand alone. ${inner}`;
    case "text":
      return "Not one line of it had room.";
    case "empty":
      return "There is nothing in it where it could be cut.";
    case "frame":
      return "What is in it had room, but not its padding and border.";
    case "first":
      return `Nothing of it could stay, because its first part had no room. ${inner}`;
    case "headings": {
      const first = part?.did === "move" && el?.querySelector(`[data-trace="${CSS.escape(part.along[0] ?? "")}"]`);
      return isKept(first || null) ? `Only something with data-keep would have stayed, and that keeps it with what follows it. ${inner}` : `Only a heading of it would have stayed, and a heading stays with what follows it. ${inner}`;
    }
  }
}

const CUT_AT = { text: "between two lines", lines: "between two lines", rows: "between two rows", cells: "inside its cells", blocks: "between two parts" } as const;

/** The element that a decision is about, on the page before it or the page after it. */
function find(id: string, page: HTMLElement | undefined, within?: Element | null): HTMLElement | null {
  const selector = `[data-trace="${CSS.escape(id)}"]`;
  if (within?.matches(selector)) return within as HTMLElement;
  return (within ?? page)?.querySelector<HTMLElement>(selector) ?? null;
}

/** What a decision and those inside it are about, the outermost first, as they stand on the next page. */
function chain(d: Moved, page: HTMLElement | undefined): { d: Moved; el: HTMLElement | null }[] {
  const out: { d: Moved; el: HTMLElement | null }[] = [];
  for (let at: Moved | undefined = d; at; at = at.inner) {
    const el = find(at.id, page, out.at(-1)?.el);
    // What only holds something has the id of what is around it.
    if (out.at(-1)?.d.id === at.id) out.pop();
    out.push({ d: at, el });
  }
  return out;
}

/** What only wraps a part needs as much as that part, and says nothing new. */
const wraps = (outer: Moved, inner: Moved): boolean => Math.abs(outer.needs - inner.needs) < 1;

/** The part inside that had no room. */
function decisive(d: Moved): Moved | undefined {
  let at = d.inner;
  while (at?.inner && (wraps(d, at) || (at.did === "move" && at.whole === "first"))) at = at.inner;
  return at;
}

const NEVER_CUT = new Set(["marked", "heading", "figure", "picture", "rule", "component", "entry", "table", "facts"]);

/** "The row “x” needed 12 mm and 8 mm remained." */
function innerSays(d: Moved, page: HTMLElement | undefined, around: Element | null, on: Surface): string {
  const part = decisive(d);
  if (!part) return "";
  const el = find(part.id, page, around);
  const why = part.did === "move" && NEVER_CUT.has(part.whole) ? ` ${whyWhole(part, el, "", on)}` : "";
  return `${upper(el ? called(el) : "that part")} ${needed(part)}.${why}`;
}

const RULES_INSIDE = new Set(["first", "row", "headings", "text", "empty"]);

/** Where the rule was decided that kept it whole: in what it wraps, when that is all there is in it. */
function ruling(d: Moved & { did: "move" }, el: HTMLElement | null, page: HTMLElement | undefined): { d: Moved & { did: "move" }; el: HTMLElement | null } {
  const { inner } = d;
  if (d.whole !== "first" || inner?.did !== "move" || !wraps(d, inner) || !RULES_INSIDE.has(inner.whole)) return { d, el };
  return ruling(inner, find(inner.id, page, el), page);
}

/** The part that would have had to fit for the rest to be cut instead of moved. */
function deciding(d: Moved & { did: "move" }, el: HTMLElement | null, page: HTMLElement | undefined, on: Surface): Reason["part"] {
  const rule = ruling(d, el, page);
  const part = ["first", "row", "headings"].includes(rule.d.whole) ? decisive(rule.d) : undefined;
  const about = part && find(part.id, page, rule.el);
  return about ? { link: linkTo(about, on), needs: part.needs, room: part.room } : null;
}

function movedSays(d: Moved & { did: "move" }, el: HTMLElement | null, subject: string, page: HTMLElement | undefined, on: Surface): string {
  const along = d.along.map((id) => find(id, page)).filter((e) => e !== null);
  const row = along[0]?.tagName === "TR";
  const company = along.length ? ` ${along.map(called).map((s, i) => (i ? s[0]!.toLowerCase() + s.slice(1) : s)).join(" and ")} went with it, ${row ? "so that no row stands alone" : `because ${together(along.at(-1))}`}.` : "";
  const rule = ruling(d, el, page);
  return `${subject} ${needed(d)}. ${whyWhole(rule.d, rule.el, innerSays(rule.d, page, rule.el, on), on)}${company}`.replace(/\s+/g, " ").trim();
}

/** The one that ended a page. The others on it are about blocks that stayed. */
const ending = (decisions: readonly Decision[] | undefined) => {
  const last = decisions?.at(-1);
  return last && last.did !== "title" ? last : undefined;
};
/** Nothing comes after a block on its page when it had to be fitted to the whole of it. */
const filled = (d: Overrun, page: HTMLElement | undefined): HTMLElement | null => find(d.id, page);

const BEGINS: Record<PageKind, string> = {
  cover: "This is a page of its own in the theme, with kind=\"cover\".",
  toc: "The contents begin on a new page.",
  body: "This part of the report begins on a new page.",
  page: "This is a page of its own in the theme.",
};

/** The header, footer or background that something belongs to. "page" is around the text. */
const furnitureOf = (el: Element): string | undefined => /^(header|footer|background|page)@/.exec(words(idOf(el))[0] ?? "")?.[1];

/** The first block of the text on a page. */
export const firstBlock = (page: HTMLElement): Element | null =>
  page.querySelector(".sk-page-body [data-trace-copy]") ?? Array.from(page.querySelectorAll("[data-trace-copy]")).find((el) => !furnitureOf(el)) ?? null;

export function explain(el: HTMLElement, on: Surface): Reason[] {
  const { sheets, trace } = on;
  const page = sheetOf(el, on);
  if (!trace || !page) return [];
  const at = sheets.indexOf(page);
  const unknown = reason("unknown", `On page ${at + 1}`, "The reason isn't known.");
  if (trace.length !== sheets.length) return [unknown];
  const furniture = furnitureOf(el);
  if (furniture) return [reason("margin", "Drawn on each page", `It belongs to ${furniture === "page" ? "what stands around the text" : `the ${furniture}`}. Nothing in it moves to another page.`)];

  const parts = partsOf(el, on).map((p) => sheets.indexOf(sheetOf(p, on)!));
  const out: Reason[] = [];
  if (parts.includes(at - 1)) out.push(over(el, at - 1, on));
  else out.push(...placed(el, at, on));
  for (const d of trace[at]!.decisions) out.push(...here(d, el, page, on));
  if (parts.includes(at + 1)) out.push(over(el, at, on));
  // Both ends of a part can have the same reason.
  return out.filter((r, i) => out.findIndex((x) => x.title === r.title && x.text === r.text) === i).slice(0, 8);
}

/** Something that stands on page `i` and on the next one. */
function over(el: HTMLElement, i: number, on: Surface): Reason {
  const next = on.sheets[i + 1];
  const [from, to] = [i + 1, i + 2];
  const d = ending(on.trace![i]!.decisions);
  const head = el.closest("thead");
  if (head) return reason("repeated", `Shown again on page ${to}`, "A table that goes on on another page shows its head there again.");
  if (!d) return reason("unknown", `On pages ${from} and ${to}`, "The reason isn't known.");
  const title = `Goes on from page ${from} to ${to}`;
  if (d.did === "break") return reason("split", title, "There is a page break in it.", { source: writtenAt(words(d.id).at(-1))?.source });
  if (d.did === "h1") {
    const h1 = find(d.id, next);
    return reason("split", title, "This theme starts a new page with each main heading.", { by: h1 && linkTo(h1, on) });
  }
  if (d.did === "scale" || d.did === "over") {
    const all = filled(d, on.sheets[i]);
    return reason("split", title, `${all ? upper(called(all)) : "One block"} fills page ${from}.`, { by: all && linkTo(all, on) });
  }
  const links = chain(d, next);
  const parts = partsOf(el, on);
  const own = links.findLast((l) => l.d.did === "split" && l.el && parts.includes(l.el));
  if (own && own.d.did === "split") {
    const part = decisive(own.d);
    const inner = part && find(part.id, next, own.el);
    return reason("split", `Cut between page ${from} and ${to}`, `It ${needed(own.d)}, so it was cut ${CUT_AT[own.d.at]}. ${innerSays(own.d, next, own.el, on)}`.trim(), { by: inner && linkTo(inner, on), over: own.d });
  }
  const outer = links[0]!;
  if (!outer.el || !parts.some((p) => p.contains(outer.el))) {
    // It is in something that was cut, and not the part of it that was: a cell of a row that isn't.
    const around = links.findLast((l) => l.d.did === "split" && l.el && partsOf(l.el, on).some((p) => p.contains(el)));
    if (around) return reason("split", title, `${upper(called(around.el!))} ${needed(around.d)}, so it was cut ${CUT_AT[(around.d as Moved & { did: "split" }).at]}.`, { by: linkTo(around.el!, on), over: around.d });
    return reason("unknown", title, "The reason isn't known.");
  }
  const says = outer.d.did === "move" ? movedSays(outer.d, outer.el, upper(called(outer.el)), next, on) : `${upper(called(outer.el))} ${needed(outer.d)}, so it was cut ${CUT_AT[outer.d.at]}.`;
  return reason("split", title, says, { by: linkTo(outer.el, on), over: outer.d });
}

/** Why something, or its first part, is on page `at`. */
function placed(el: HTMLElement, at: number, on: Surface): Reason[] {
  const { sheets, trace } = on;
  const page = sheets[at]!;
  const { begins } = trace![at]!;
  const first = firstBlock(page);
  const leads = !!first && (first.contains(el) || el.contains(first));
  const here = at + 1;
  const fits = (more: Reason[] = []) => [reason("fits", `Fits on page ${here}`, "It follows what comes before it, and there is room for it. Nothing moved it."), ...more];
  if (begins) {
    const start = reason("start", here === 1 && begins !== "cover" ? "At the start of the report" : `Starts page ${here}`, here === 1 && begins === "cover" ? "This is the cover." : BEGINS[begins]);
    return leads || begins === "cover" || begins === "page" ? [start] : fits();
  }
  const d = ending(trace![at - 1]?.decisions);
  if (!d) return leads ? [reason("unknown", `On page ${here}`, "The reason isn't known.")] : fits();

  const title = `Moved from page ${at} to ${here}`;
  if (d.did === "break" || d.did === "h1") {
    const h1 = d.did === "h1" ? find(d.id, page) : null;
    const source = d.did === "break" ? (writtenAt(words(d.id).at(-1))?.source ?? null) : null;
    const text = d.did === "h1" ? "This theme starts a new page with each main heading." : source ? "There is a page break before it in the theme." : "There is a page break before it in the report.";
    const why = reason("break", `Starts page ${here}`, text, { source, by: h1 && h1 !== el ? linkTo(h1, on) : null });
    return leads ? [why] : fits([{ ...why, title: `Why page ${here} starts there` }]);
  }

  if (d.did === "scale" || d.did === "over") {
    const all = filled(d, sheets[at - 1]);
    const why = reason("break", `Starts page ${here}`, `${all ? upper(called(all)) : "The block before it"} fills page ${at}.`, { by: all && linkTo(all, on) });
    return leads ? [why] : fits([{ ...why, title: `Why page ${here} starts there` }]);
  }

  const links = chain(d, page);
  for (const { d, el: about } of links) {
    if (d.did !== "move") continue;
    if (about === el) return [reason("moved", title, movedSays(d, el, "It", page, on), { over: d, part: deciding(d, el, page, on) })];
    const along = d.along.map((id) => find(id, page)).find((e) => e?.contains(el));
    if (along && about) {
      const says = along.tagName === "TR" ? "The last row of a table doesn't stand alone on a page, so this one went with it." : `${upper(together(along))}.`;
      return [reason("moved", title, `${along === el ? "" : `It is in ${lower(called(along))}. `}${says} ${movedSays({ ...d, along: [] }, about, upper(called(about)), page, on)}`, { by: linkTo(about, on), over: d, part: deciding(d, about, page, on) })];
    }
    if (about?.contains(el)) return [reason("moved", title, `It is in ${lower(called(about))}, which moved as a whole. ${movedSays(d, about, "That", page, on)}`, { by: linkTo(about, on), over: d, part: deciding(d, about, page, on) })];
    if (about && el.contains(about)) return [reason("moved", title, `It begins with ${lower(called(about))}. ${movedSays(d, about, "That", page, on)}`, { by: linkTo(about, on), over: d, part: deciding(d, about, page, on) })];
  }
  const cut = links.findLast((l) => l.d.did === "split" && l.el?.contains(el));
  if (cut) {
    const split = cut.d as Moved & { did: "split" };
    return [reason("moved", `On page ${here}, after a cut`, `It is in ${lower(called(cut.el!))}, which was cut before it. That ${needed(split)}, so it was cut ${CUT_AT[split.at]}.`, { by: linkTo(cut.el!, on), over: split })];
  }
  if (leads) return [reason("unknown", `On page ${here}`, "The reason isn't known.")];
  const lead = links[0]!;
  const why = lead.d.did === "move" ? movedSays(lead.d, lead.el, lead.el ? upper(called(lead.el)) : "What stands first", page, on) : `${lead.el ? upper(called(lead.el)) : "What stands first"} ${needed(lead.d)}, so it was cut ${CUT_AT[lead.d.at]}.`;
  return fits([reason("break", `Why page ${here} starts there`, why, { by: lead.el && linkTo(lead.el, on), over: lead.d })]);
}

const lower = (s: string): string => (/^(?:The) /.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** What was done to it on the page where it stands. */
function here(d: Decision, el: HTMLElement, page: HTMLElement, on: Surface): Reason[] {
  if (d.did !== "scale" && d.did !== "over" && d.did !== "title") return [];
  const about = find(d.id, page);
  if (!about?.contains(el)) return [];
  const by = about === el ? null : linkTo(about, on);
  const it = by ? upper(called(about)) : "It";
  if (d.did === "title") {
    const pt = (px: number) => `${Math.round(px * 7.5) / 10} pt`;
    return [reason("smaller", "Smaller letters", `A word in “${wordsIn(about, 60)}” is wider than its line, so its letters went from ${pt(d.from)} to ${pt(d.to)}.`, { by })];
  }
  const size = `${it} needs ${mm(d.needs)} and a whole page has ${mm(d.room)}.`;
  if (d.did === "over") return [reason("over", "Taller than a page", `${size} It can't be cut or made smaller, so the end of it is cut off.`, { by, over: d })];
  const percent = `${Math.round(d.to * 1000) / 10}%`;
  return [reason("smaller", `Made smaller, to ${percent}`, `${size} ${d.picture ? "It is never cut, so its picture was made smaller." : `It is never cut, so all of it is drawn at ${percent} of its size.`}`, { by, over: d })];
}
