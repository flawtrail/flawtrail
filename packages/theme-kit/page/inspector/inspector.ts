import type { ThemeCode } from "@flawtrail/core";
import { computed, shallowReactive, shallowRef, type ComputedRef } from "vue";
import { inMm, isInspection, type Inspection, type Request, type State } from "../../src/inspection";
import { tagOf } from "../inspect";
import { dataOf } from "./data";
import { explain } from "./explain";
import { byLine, byRef, idOf, isComponent, linkTo, nameOf, nearestSource, partsOf, refOf, sameLine, selectableAt, sheetOf, sourceOf, words, wordsIn, writtenAt, type Surface } from "./find";
import { follow } from "./follow";
import { boxOf, measure, onPaper } from "./measure";
import { stylesOf } from "./styles";

// The one selection. The page, the editor around it and an agent all see this one, and all of
// them change it with the same requests.

/** What shows things: the report's pages, or the components. */
export interface View extends Surface {
  /** Brings an element to where it can be seen, when it isn't there. */
  show: (el: HTMLElement) => void;
  /** Where somebody is now, for a selection that begins with the keyboard. */
  current: () => HTMLElement | undefined;
  /** Of the theme on it. */
  version: string;
}

export interface Inspector {
  /** Whether a press on the page selects something. */
  readonly inspecting: boolean;
  /** What is outlined, as it stands on the screen now. */
  readonly element: HTMLElement | null;
  readonly hovered: HTMLElement | null;
  readonly state: State;
  /** Counts up when things have moved: outlines have to be drawn again. */
  readonly drawn: number;
  readonly view: View | null;
  /** The pages are new, or others: finds what was selected in them. Null when there are none any more. */
  look: (view: View | null) => void;
  hover: (at: Element | null) => void;
  select: (at: Element | null) => void;
  /** To the element around it, the first in it, or the one beside it. */
  walk: (to: "out" | "in" | "next" | "previous") => void;
  ask: (r: Request) => void;
  /** First what is selected, then the inspector itself. */
  escape: () => void;
}

export function inspectElement(el: HTMLElement, on: Surface): Inspection {
  const page = on.trace ? sheetOf(el, on)! : null;
  const own = sourceOf(el, on);
  const near = own ? null : nearestSource(el, on);
  const path: HTMLElement[] = [];
  for (let at: HTMLElement | null = el; at; at = selectableAt(at.parentElement)) path.unshift(at);
  const same = sameLine(el, on);
  const parts = partsOf(el, on);
  const look = () => ({ layout: measure(el, page, !!on.trace), reasons: explain(el, on) });
  return {
    ref: refOf(el, on),
    name: nameOf(el),
    tag: tagOf(el).slice(0, 400),
    text: wordsIn(el, 160),
    origin: own ? "theme" : "built-in",
    source: own ?? near?.source ?? null,
    near: near?.el ? linkTo(near.el, on) : null,
    path: path.slice(-60).map((e) => ({ ...linkTo(e, on), component: isComponent(e) })),
    page: page && on.sheets.indexOf(page) + 1,
    pages: on.trace ? on.sheets.length : 0,
    parts: on.trace ? parts.map((p) => on.sheets.indexOf(sheetOf(p, on)!) + 1).slice(0, 400) : [],
    instance: { n: Math.max(1, same.findIndex((list) => list.includes(el)) + 1), of: Math.max(1, same.length) },
    ...(page ? onPaper(page, look) : look()),
    styles: stylesOf(el, on),
    data: dataOf(el, on),
  };
}

/** `63.4 × 20 mm`, beside its outline. */
export function sizeOf(el: HTMLElement, on: Surface | null): string {
  const page = on?.trace && sheetOf(el, on);
  const { left, top, right, bottom } = page ? onPaper(page, () => boxOf(el)) : boxOf(el);
  return `${inMm(right - left)} × ${inMm(bottom - top)} mm`;
}

/** The element that was selected, on pages that were made again. */
export function findAgain(was: { ref: string; code: ThemeCode | null | undefined; page: number | null }, on: Surface): HTMLElement | null {
  const [, id = "", nth = ""] = /^(.*?)( \*\d+)?$/s.exec(was.ref) ?? [];
  const now = follow(id, was.code, on.ctx.tokens.code);
  /** The part on the page it was on, or the first. */
  const part = (parts: HTMLElement[]) => parts.find((p) => on.sheets.indexOf(sheetOf(p, on)!) + 1 === was.page) ?? parts[0] ?? null;
  if (!now.includes(null)) {
    const found = byRef(now.join(" ") + nth, on);
    if (found.length) return part(found);
  }
  // Something around it is another one now. What its own line drew the most like it before.
  const line = writtenAt(now.at(-1) ?? undefined);
  if (!line) return null;
  const alike = (el: Element) => words(idOf(el)).filter((w) => now.includes(w)).length;
  const probe = on.sheets.flatMap((s) => Array.from(s.querySelectorAll<HTMLElement>(`[data-trace*="${CSS.escape(line.key)}"]`))).filter((e) => writtenAt(words(idOf(e)).at(-1))?.key === line.key);
  const best = probe.sort((a, b) => alike(b) - alike(a))[0];
  return best ? part(partsOf(best, on)) : null;
}

export function createInspector(): Inspector {
  const it = shallowReactive({ inspecting: false, element: null as HTMLElement | null, hovered: null as HTMLElement | null, selected: null as Inspection | null, gone: null as string | null, because: "pages" as State["because"], drawn: 0 });
  const view = shallowRef<View | null>(null);
  /** The theme that the selection was made in. */
  let code: ThemeCode | null | undefined;
  /** What was selected and isn't in the report any more. It can come back, when somebody takes a change back. */
  let lost: Inspection | null = null;

  const set = (el: HTMLElement | null, because: State["because"], gone: string | null = null) => {
    const on = view.value;
    it.element = el && on ? el : null;
    it.selected = null;
    it.gone = gone;
    it.because = because;
    it.drawn++;
    if (!it.element || !on) return;
    code = on.ctx.tokens.code;
    const found = inspectElement(it.element, on);
    if (!isInspection(found)) throw new Error("The inspector found something that has no place in its own model.");
    it.selected = found;
    if (because !== "pages") on.show(it.element);
  };
  const go = (parts: HTMLElement[], because: State["because"] = "person") => {
    const page = it.element && view.value ? sheetOf(it.element, view.value) : undefined;
    const el = parts.find((p) => page?.contains(p)) ?? parts[0];
    if (el) set(el, because);
  };
  const step = (list: readonly HTMLElement[], at: number, by: 1 | -1) => list[(at + by + list.length) % list.length];

  const ask = (r: Request) => {
    const on = view.value;
    if (r.say === "inspect") {
      it.inspecting = r.on;
      it.hovered = null;
      if (!r.on || it.gone) set(null, "person");
      return;
    }
    if (r.say === "clear") return set(null, "person");
    if (!on || !it.inspecting) return;
    if (r.say === "pick") return go(byRef(r.ref, on));
    if (r.say === "line") {
      const parts = byLine(r.file, r.line, on);
      // The cursor moved on the line that is selected: another turn of its loop can be, and stays.
      const same = parts[0] && it.element && sameLine(it.element, on).some((list) => list.includes(parts[0]!));
      return same ? undefined : go(parts, "line");
    }
    if (!it.element) return;
    const by = r.by === "next" ? 1 : -1;
    if (r.say === "part") {
      const parts = partsOf(it.element, on);
      const el = step(parts, parts.indexOf(it.element), by);
      return el && set(el, "person");
    }
    const all = sameLine(it.element, on).map((parts) => parts[0]!);
    const el = step(all, all.findIndex((first) => partsOf(first, on).includes(it.element!)), by);
    if (el) set(el, "person");
  };

  const inner = (el: Element): HTMLElement[] => Array.from(el.children).flatMap((c) => (c.hasAttribute("data-trace") ? [c as HTMLElement] : inner(c)));
  const state: ComputedRef<State> = computed(() => ({ say: "state", inspecting: it.inspecting, selected: it.selected, gone: it.gone, because: it.because }));

  return {
    get inspecting() { return it.inspecting; },
    get element() { return it.element; },
    get hovered() { return it.hovered; },
    get drawn() { return it.drawn; },
    get state() { return state.value; },
    get view() { return view.value; },
    look(next) {
      const was = it.selected ?? (it.gone === null ? null : lost);
      view.value = next;
      it.hovered = null;
      const el = next && was ? findAgain({ ref: was.ref, code, page: was.page }, next) : null;
      lost = el ? null : was;
      set(el, "pages", next && was && !el ? was.name : null);
    },
    hover(at) {
      it.hovered = it.inspecting ? selectableAt(at) : null;
    },
    select(at) {
      const el = selectableAt(at);
      if (it.inspecting && el) set(el, "person");
    },
    walk(to) {
      const on = view.value;
      if (!on || !it.inspecting) return;
      if (!it.element) {
        const sheet = on.current() ?? on.sheets[0];
        // In its text rather than in what stands around that.
        const first = sheet && (inner(sheet.querySelector(".sk-page-body") ?? sheet)[0] ?? inner(sheet)[0]);
        return first && set(first, "person");
      }
      if (to === "out") {
        const around = selectableAt(it.element.parentElement);
        return around ? set(around, "person") : undefined;
      }
      if (to === "in") {
        const first = inner(it.element)[0];
        return first && set(first, "person");
      }
      const around = selectableAt(it.element.parentElement);
      const beside = around ? inner(around) : on.sheets.flatMap((s) => (s.hasAttribute("data-trace") ? [s] : inner(s)));
      const el = beside[beside.indexOf(it.element) + (to === "next" ? 1 : -1)];
      if (el) set(el, "person");
    },
    ask,
    escape() {
      if (it.element || it.gone) set(null, "person");
      else ask({ say: "inspect", on: false });
    },
  };
}
