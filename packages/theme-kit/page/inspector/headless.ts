import type { ThemeCode } from "@flawtrail/core";
import type { Block, PageLayout, Pages, PageStart, PlacedBlock, Wanted } from "../../src/inspection";
import { explain, firstBlock } from "./explain";
import { byLine, byRef, linkTo, nameOf, nearestSource, refOf, sameLine, selectableAt, sheetOf, sourceOf, wordsIn, type Surface } from "./find";
import { findAgain, inspectElement } from "./inspector";
import { boxOf, rectOf, unusedOn } from "./measure";

// The same answers as in the inspector, for pages in a browser that nobody looks at: `mcp`
// asks for them. They have their real size there.

const BLOCKS = 60;

function matching(by: Wanted, on: Surface): HTMLElement[] {
  const within = (el: HTMLElement) => !by.page || on.sheets[by.page - 1]?.contains(el);
  if (by.ref) {
    const parts = byRef(by.ref, on);
    return parts.filter(within).slice(0, 1).concat(parts.slice(0, 1)).slice(0, 1);
  }
  if (by.file && by.line) {
    const [first] = byLine(by.file, by.line, on);
    return first ? sameLine(first, on).flatMap((parts) => parts.find(within) ?? []) : [];
  }
  const says = by.text?.replace(/\s+/g, " ").trim().toLowerCase();
  const found = new Set<HTMLElement>();
  for (const sheet of on.sheets) {
    if (by.page && sheet !== on.sheets[by.page - 1]) continue;
    for (const el of [sheet, ...Array.from(sheet.querySelectorAll<HTMLElement>(by.selector || "[data-trace]"))]) {
      if (by.selector && !el.matches(by.selector)) continue;
      const it = selectableAt(el);
      if (it && (!says || (it.textContent ?? "").replace(/\s+/g, " ").toLowerCase().includes(says))) found.add(it);
    }
  }
  const all = [...found];
  // Everything around a text has it too: the smallest ones are meant.
  return says && !by.selector ? all.filter((el) => !all.some((o) => o !== el && el.contains(o))) : all;
}

export function pagesOf(on: Surface): Pages {
  const blocksOn = (sheet: HTMLElement): HTMLElement[] => {
    const flow = /^(?:body|toc)$/.test(sheet.dataset.kind ?? "") ? sheet.querySelector(":scope > .sk-page-body")?.firstElementChild : sheet;
    return Array.from(flow?.children ?? []).filter((c): c is HTMLElement => !c.matches(".sk-chrome, style") && rectOf(c).bottom > rectOf(c).top);
  };
  /** A block, or what in it can be selected. */
  const known = (el: HTMLElement) => (el.hasAttribute("data-trace") ? el : el.querySelector<HTMLElement>("[data-trace]"));
  const place = (b: HTMLElement, sheet: HTMLElement): Omit<Block, "reasons"> => {
    const [el, box] = [known(b), boxOf(b)];
    const area = sheet.querySelector(":scope > .sk-page-body") ?? sheet;
    return { ref: el ? refOf(el, on) : "", name: nameOf(b), text: wordsIn(b, 100), source: el && (sourceOf(el, on) ?? nearestSource(el, on)?.source ?? null), top: box.top - rectOf(area).top, height: box.bottom - box.top };
  };
  return {
    element(by) {
      const all = matching(by, on);
      const el = all[(by.nth ?? 1) - 1];
      return { of: all.length, found: el ? inspectElement(el, on) : null };
    },
    page(n): PageLayout | null {
      const sheet = on.sheets[n - 1];
      if (!sheet) return null;
      const body = sheet.querySelector(":scope > .sk-page-body");
      const [paper, area] = [rectOf(sheet), body && rectOf(body)];
      const all = blocksOn(sheet);
      const blocks = all.slice(0, BLOCKS).map((b): Block => {
        const el = known(b);
        return { ...place(b, sheet), reasons: el ? explain(el, on) : [] };
      });
      return { page: n, pages: on.sheets.length, kind: sheet.dataset.kind ?? "", width: paper.right - paper.left, height: paper.bottom - paper.top, area: area ? area.bottom - area.top : null, unused: unusedOn(sheet), blocks, more: all.length - blocks.length };
    },
    starts: () =>
      on.sheets.map((sheet, i): PageStart => {
        const el = known((firstBlock(sheet) as HTMLElement | null) ?? sheet);
        const reason = el && explain(el, on).find((r) => r.kind !== "smaller" && r.kind !== "over");
        return { page: i + 1, kind: sheet.dataset.kind ?? "", first: el ? linkTo(el, on) : null, source: el && (sourceOf(el, on) ?? nearestSource(el, on)?.source ?? null), reason: reason ?? null, left: i ? unusedOn(on.sheets[i - 1]!) : null };
      }),
    blocks: () => on.sheets.flatMap((sheet, i) => blocksOn(sheet).map((b): PlacedBlock => ({ ...place(b, sheet), page: i + 1 }))),
    now: (refs, before) =>
      refs.map((ref) => {
        const el = findAgain({ ref, code: before as ThemeCode | null, page: null }, on);
        return el && refOf(el, on);
      }),
    place(n, ref) {
      const sheet = on.sheets[n - 1];
      if (!sheet) return null;
      const part = ref === null ? sheet : byRef(ref, on).find((p) => sheetOf(p, on) === sheet);
      if (!part) return null;
      const box = boxOf(part);
      return { x: box.left + scrollX, y: box.top + scrollY, width: box.right - box.left, height: box.bottom - box.top };
    },
  };
}
