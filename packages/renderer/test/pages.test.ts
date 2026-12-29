// @vitest-environment happy-dom
import { loadTexts } from "@flawtrail/i18n/files";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, shallowReactive, type App } from "vue";
import { PagedDocument, createRenderContext, reportComponents, type Decision, type PaginateResult, type RenderContextInput } from "../src/index";
import { SAMPLE_META, THEME_CODE_FORMAT, build, parseThemeTokens, type DocNode, type ThemeCode } from "@flawtrail/core";

// Documents on pages, with a layout made up for the test: a page has room for
// 1000 pixels, every line is 20 pixels high and holds 50 characters. Each thing
// that is measured takes a millisecond, so time only passes with the work.

loadTexts();

const PAGE = 1000;
const LINE = 20;
const COLUMNS = 50;
let clock = 0;
/** When the browser had time for something else. */
let rests: number[] = [];

const lines = (chars: number) => Math.max(1, Math.ceil(chars / COLUMNS));
const isText = (el: Element) => /^(P|H\d|PRE|FIGCAPTION|LABEL)$/.test(el.tagName) || !el.children.length;
function heightOf(el: Element): number {
  if (el.matches(".sk-chrome, .sk-watermark, colgroup, img, style")) return 0;
  if (el.matches(".sk-page, .sk-page-body")) return PAGE;
  const kids = Array.from(el.children);
  if (el.tagName === "TR") return Math.max(...kids.map(heightOf));
  return isText(el) ? lines(el.textContent!.length) * LINE : kids.reduce((sum, k) => sum + heightOf(k), 0);
}
function topOf(el: Element): number {
  if (el.matches(".sk-page") || !el.parentElement) return 0;
  let top = topOf(el.parentElement);
  if (el.parentElement.tagName !== "TR") for (let k = el.previousElementSibling; k; k = k.previousElementSibling) top += heightOf(k);
  return top;
}
const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => null }) as DOMRect;

function childrenOf(this: HTMLElement) {
  return this.children;
}

let app: App | null = null;
beforeEach(() => {
  clock = 0;
  rests = [];
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    clock++;
    return rect(topOf(this), heightOf(this));
  });
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
    let el = this.startContainer.parentElement!;
    while (!isText(el)) el = el.parentElement!;
    let before = this.startOffset;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n && n !== this.startContainer; n = walk.nextNode()) before += n.textContent!.length;
    return rect(topOf(el) + Math.floor(before / COLUMNS) * LINE, LINE);
  });
  // What this DOM doesn't have, or gets wrong: nothing is ever `:not(:empty)`.
  const all = Element.prototype.querySelectorAll;
  vi.spyOn(Element.prototype, "querySelectorAll").mockImplementation(function (this: Element, selector: string) {
    return all.call(this, selector.replaceAll(":not(:empty)", ""));
  });
  Object.defineProperty(HTMLTableSectionElement.prototype, "rows", { configurable: true, get: childrenOf });
  Object.defineProperty(HTMLTableRowElement.prototype, "cells", { configurable: true, get: childrenOf });
  vi.stubGlobal("scheduler", { postTask: (task: () => void) => (rests.push(clock), setTimeout(task)) });
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const { doc, h: heading, p, cmp } = build;
/** A paragraph of some lines that says which one it is. */
const words = (n: number, count = 4) => p(`Paragraph ${n}. ${"word ".repeat(count * 10)}`.slice(0, count * COLUMNS).trim());
const chapters = (count: number, each = 12): DocNode[] => Array.from({ length: count }, (_, c) => [heading(1, `Chapter ${c + 1}`), ...Array.from({ length: each }, (_, i) => words(c * 100 + i))]).flat();

const context = (mode: "preview" | "print" = "preview", tokens: object = {}, more: Partial<RenderContextInput> = {}) => {
  const theme = parseThemeTokens(tokens);
  return createRenderContext({ tokens: theme, meta: SAMPLE_META, components: reportComponents(theme, []), mode, ...more });
};

function open(blocks: DocNode[], opts: { live?: boolean; ctx?: ReturnType<typeof context> } = {}) {
  const props = shallowReactive({ doc: doc(...blocks), ctx: opts.ctx ?? context(), debounce: 0, live: opts.live ?? true });
  const done: PaginateResult[] = [];
  /** What was on the screen each time new pages came. */
  const shown: { at: number; pages: number }[] = [];
  const box = document.body.appendChild(document.createElement("div"));
  const pages = () => Array.from(box.querySelectorAll<HTMLElement>(".sk-paged > .sk-page"));
  app = createApp({ render: () => h(PagedDocument, { ...props, onPaginated: (r: PaginateResult) => void done.push(r), onShown: () => void shown.push({ at: clock, pages: pages().length }) }) });
  app.mount(box);
  const settled = async (n = done.length + 1) => {
    await vi.waitFor(() => expect(done.length).toBeGreaterThanOrEqual(n), { timeout: 20_000, interval: 2 });
    await nextTick();
    return pages();
  };
  return { props, done, shown, pages, settled, write: (...next: DocNode[]) => void (props.doc = doc(...next)) };
}
const look = (pages: HTMLElement[]) => pages.map((e) => e.outerHTML.replace(/<!--.*?-->/g, ""));
async function fresh(blocks: DocNode[], ctx?: ReturnType<typeof context>) {
  app?.unmount();
  return look(await open(blocks, { ctx }).settled());
}

describe("a long document on the screen", () => {
  it("shows its first pages at once, and never keeps the browser busy for long", async () => {
    const { settled, shown, done } = open(chapters(40));
    const pages = await settled();
    expect(pages.length).toBeGreaterThan(40);
    expect(shown[0]!.pages).toBeLessThan(6);
    expect(shown[0]!.at).toBeLessThan(clock / 20);
    // One block more than there was time for, at the most.
    const steps = rests.map((at, i) => at - (rests[i - 1] ?? 0));
    expect(Math.max(...steps)).toBeLessThan(40);
    expect(done).toHaveLength(1);
  });

  it("has every word once, the page numbers and the contents when it is ready", async () => {
    const blocks = chapters(12);
    const pages = await open(blocks).settled();
    const text = pages.map((e) => e.querySelector(".sk-prose:not(.sk-toc)")?.textContent ?? "").join(" ");
    for (const n of [0, 5, 11, 604, 1111]) expect(text.split(`Paragraph ${n}.`)).toHaveLength(2);
    expect(text.match(/word/g)).toHaveLength(blocks.map((b) => JSON.stringify(b).match(/word/g)?.length ?? 0).reduce((a, b) => a + b));
    const at = pages.findIndex((e) => e.querySelector("h1")?.textContent?.includes("Chapter 7"));
    const entry = pages.flatMap((e) => Array.from(e.querySelectorAll(".sk-toc-entry"))).find((e) => e.textContent!.includes("Chapter 7"))!;
    expect(entry.querySelector(".sk-toc-page")!.textContent).toBe(String(at));
    expect(pages.map((e) => e.dataset.page)).toEqual(pages.map((_, i) => String(i + 1)));
    expect(pages[at]!.querySelector(".sk-page-footer")!.textContent).toContain(`${at} / ${pages.length - 1}`);
  });

  it("makes only the pages again that a change touches", async () => {
    const blocks = chapters(20);
    const { settled, write } = open(blocks);
    const before = await settled();
    const place = blocks.findIndex((b) => JSON.stringify(b).includes("Paragraph 903."));
    const next = [...blocks];
    next[place] = p("Something else.");
    clock = 0;
    write(...next);
    const after = await settled(2);
    const made = after.filter((e) => !before.includes(e));
    expect(made.length).toBeLessThanOrEqual(3);
    expect(made.map((e) => e.textContent).join()).toContain("Something else.");
    expect(look(after)).toEqual(await fresh(next));
  });

  it.each<[string, (blocks: DocNode[]) => DocNode[]]>([
    ["a page more near the start", (b) => [b[0]!, ...Array.from({ length: 15 }, (_, i) => words(9000 + i)), ...b.slice(1)]],
    ["a chapter less", (b) => [...b.slice(0, 13), ...b.slice(26)]],
    ["the last chapter first", (b) => [...b.slice(-13), ...b.slice(0, -13)]],
    ["more after the end", (b) => [...b, words(9000), words(9001)]],
    ["a page break in the middle", (b) => [...b.slice(0, 30), build.pageBreak(), ...b.slice(30)]],
    ["the same chapter twice", (b) => [...b, ...b.slice(0, 13)]],
    ["nothing but a title", (b) => b.slice(0, 1)],
    ["another numbered figure before the others", (b) => [figure("New"), ...b]],
  ])("comes out like a new one with %s", async (_, change) => {
    const blocks = [...chapters(4), figure("One"), ...chapters(3), figure("Two"), words(1)];
    const ctx = context("preview", { components: { captionNumbering: true } });
    const { settled, write } = open(blocks, { ctx });
    await settled();
    const next = change(blocks);
    write(...next);
    expect(look(await settled(2))).toEqual(await fresh(next, ctx));
  });

  it("counts the figures on, although each page counts for itself", async () => {
    const ctx = context("preview", { components: { captionNumbering: true } });
    const pages = await open([figure("One"), figure("Two"), ...chapters(3), figure("Three")], { ctx }).settled();
    const last = pages.find((e) => e.textContent!.includes("Three"))!;
    expect(last.querySelector<HTMLElement>(".sk-page-body")!.style.counterReset).toBe("sk-figure 2");
  });

  it("drops a layout when a newer one starts", async () => {
    const { settled, write, shown, done, pages } = open(chapters(40));
    await vi.waitFor(() => expect(shown.length).toBeGreaterThan(0), { interval: 1 });
    write(heading(1, "Short"), p("All there is now."));
    await settled();
    await new Promise((r) => setTimeout(r, 50));
    expect(done).toHaveLength(1);
    expect(pages().map((e) => e.textContent).join()).not.toContain("Chapter");
    expect(pages().map((e) => e.textContent).join()).toContain("All there is now.");
    expect(document.querySelector(".sk-staging")).toBeNull();
  });

  it("makes every page again for another look", async () => {
    const { settled, props } = open(chapters(3));
    const before = await settled();
    props.ctx = context("preview", { page: { margins: { top: 40, right: 40, bottom: 40, left: 40 } } });
    const after = await settled(2);
    expect(after.some((e) => before.includes(e))).toBe(false);
  });

  it("draws the number of pages again when it changes", async () => {
    const blocks = chapters(6);
    const { settled, write } = open(blocks);
    const before = await settled();
    write(...blocks, ...chapters(2).map((b) => (b.type === "heading" ? heading(1, "More") : b)));
    const after = await settled(2);
    expect(after.length).toBeGreaterThan(before.length);
    expect(after[3]).toBe(before[3]);
    expect(after[3]!.querySelectorAll(".sk-page-footer")).toHaveLength(1);
    expect(after[3]!.querySelector(".sk-page-footer")!.textContent).toContain(`3 / ${after.length - 1}`);
  });

  it("keeps every page when the theme has counters of its own", async () => {
    const code: ThemeCode = { format: THEME_CODE_FORMAT, templates: {}, styles: ".sk-prose p { counter-increment: lines; }", settings: { groups: [] } };
    const pages = await open(chapters(3), { ctx: context("preview", { code }) }).settled();
    expect(pages.length).toBeGreaterThan(4);
    expect(pages.some((e) => "far" in e.dataset)).toBe(false);
  });
});

describe("a page that a theme places itself", () => {
  const templates = { document: `<report-flow kind="toc"><a v-for="e in toc" :href="e.href">{{ e.title }} <span :data-for="e.id"></span></a></report-flow><report-page><report-body :section="sections[0].id" /></report-page><report-flow><report-body :section="sections[1].id" /></report-flow>` };
  const code: ThemeCode = { format: THEME_CODE_FORMAT, templates, styles: "", settings: { groups: [] } };

  it.each([true, false])("has its headings in the contents, with the number of the page (live: %s)", async (live) => {
    const pages = await open([heading(1, "Summary"), words(1), heading(1, "Hosts"), words(2)], { live, ctx: context(live ? "preview" : "print", { code }) }).settled();
    expect(pages).toHaveLength(3);
    const entries = Array.from(pages[0]!.querySelectorAll<HTMLElement>("[data-for]"));
    expect(entries.map((e) => e.textContent)).toEqual(["2", "3"]);
    for (const [i, e] of entries.entries()) expect(pages[i + 1]!.querySelector(`[id="${e.dataset.for}"]`)).not.toBeNull();
  });
});

describe("a document for the PDF", () => {
  it("is laid out in one go, with every page as it is on the screen", async () => {
    const blocks = [...chapters(6), cmp("severity-scale")];
    const { settled, shown } = open(blocks, { live: false, ctx: context("print") });
    const pages = await settled();
    expect(rests).toHaveLength(0);
    expect(shown).toHaveLength(1);
    expect(pages.some((e) => "far" in e.dataset)).toBe(false);
    const printed = look(pages);
    expect((await fresh(blocks)).map((x) => x.replace(/ data-far=""/, ""))).toEqual(printed);
  });

  it("keeps what is in a table row that can't be cut in every cell", async () => {
    const cell = (...content: DocNode[]): DocNode => ({ type: "tableCell", content });
    const row = (...content: DocNode[]): DocNode => ({ type: "tableRow", content });
    // The first cell could be cut where the page ends, the second is one tall paragraph.
    const tall = Array.from({ length: 12 }, (_, i) => p(`Host ${i}. ${"word ".repeat(18)}`));
    const blocks = [heading(1, "Hosts"), words(1, 30), { type: "table", content: [row(cell(...tall), cell(p("line ".repeat(290))))] }];
    const pages = await open(blocks, { live: false, ctx: context("print") }).settled();
    const text = pages.map((e) => e.textContent).join();
    for (let i = 0; i < tall.length; i++) expect(text.split(`Host ${i}.`), `Host ${i}`).toHaveLength(2);
  });
});

describe("the trace", () => {
  const args = [{ key: "lines", label: "Lines", kind: "number", default: 1 }];
  // Drawn by the theme: one that is never cut, and one that is.
  const code = {
    format: THEME_CODE_FORMAT,
    templates: { document: '<report-flow><p>Before.</p>\n<report-body /></report-flow>', footer: "<footer><b>{{ page.number }}</b></footer>" },
    styles: "",
    settings: { groups: [] },
    components: { box: { label: "Box", args, template: '<div class="box">\n  <p v-for="n in lines">Line {{ n }}</p>\n</div>' }, list: { label: "List", args, template: '<div data-flow>\n  <h4>Lines</h4>\n  <p v-for="n in lines">Line {{ n }}</p>\n</div>' } },
  } as unknown as ThemeCode;
  const box = (lines: number) => cmp("theme-box", { lines });
  const table = (rows: number, lines = 1): DocNode => {
    const row = (type: string, text: string): DocNode => ({ type: "tableRow", content: [{ type, content: [p(text)] }] });
    return { type: "table", content: [row("tableHeader", "Host"), ...Array.from({ length: rows }, (_, i) => row("tableCell", `Row ${i}. ${"x".repeat((lines - 1) * COLUMNS)}`))] };
  };
  const plain = (pages: HTMLElement[]) => look(pages).map((html) => html.replace(/ data-(?:from|trace|trace-copy)="[^"]*"/g, ""));
  const laid = async (blocks: DocNode[], tokens: object = {}, mode: "preview" | "print" = "print") => {
    const { settled, done, ...rest } = open(blocks, { live: mode === "preview", ctx: context(mode, { code, ...tokens }, { trace: true }) });
    const pages = await settled();
    return { ...rest, settled, done, pages, decisions: done[0]!.trace!.map((t) => t.decisions) };
  };
  /** What is said about an element, without its id. */
  const said = ({ id: _, ...d }: Decision) => ({ ...d, ...("along" in d && { along: d.along.length }) });
  const on = (page: HTMLElement, id: string) => Array.from(page.querySelectorAll<HTMLElement>("[data-trace]")).filter((e) => e.dataset.trace === id);

  it.each(["preview", "print"] as const)("changes nothing on the pages (%s)", async (mode) => {
    const blocks = [...chapters(2), box(70), table(60), table(4, 9), figure("One"), build.pageBreak(), words(3, 30), table(20), cmp("theme-list", { lines: 90 }), box(20), words(1, 80), heading(2, "Last"), box(12), cmp("severity-scale")];
    const tokens = { code, page: { h1NewPage: true } };
    const pages = async (trace: boolean) => {
      app?.unmount();
      return open(blocks, { live: mode === "preview", ctx: context(mode, tokens, { trace }) }).settled();
    };
    const without = look(await pages(false));
    expect(without.join()).not.toMatch(/data-(?:from|trace)/);
    expect(without.length).toBeGreaterThan(8);
    expect(plain(await pages(true))).toEqual(without);
  });

  it("says why a block that is never cut went on, with what it needed and what was left", async () => {
    const { pages, decisions } = await laid([words(1, 30), heading(2, "Figures"), box(20)]);
    // 1000 for a page: a line before, 30 lines of text and the heading leave 360, and the box has 20 lines of 20.
    expect(decisions).toEqual([[expect.objectContaining({ did: "move", whole: "component", needs: 400, room: 360 })], []]);
    const [move] = decisions[0] as [Extract<Decision, { did: "move" }>];
    expect(on(pages[1]!, move.id)[0]!.matches('.sk-cmp[data-name="theme-box"]')).toBe(true);
    expect(move.along.map((id) => on(pages[1]!, id)[0]!.textContent)).toEqual(["1.1Figures"]);
  });

  it("says what a page ended for: the rule for H1, a page break, or a block that fills it", async () => {
    const { decisions, done } = await laid([heading(1, "One"), words(1), heading(1, "Two"), build.pageBreak(), box(80), words(2)], { page: { h1NewPage: true } });
    expect(decisions.map((d) => d.map(said))).toEqual([[{ did: "h1" }], [{ did: "h1" }], [{ did: "break" }], [{ did: "scale", needs: 1600, room: 1000, to: 0.625, picture: false }], []]);
    expect(done[0]!.trace!.map((t) => t.begins)).toEqual(["body", undefined, undefined, undefined, undefined]);
  });

  it("follows a cut down to the row that didn't fit", async () => {
    const { pages, decisions } = await laid([words(1, 20), table(60)]);
    const [split] = decisions[0] as [Extract<Decision, { did: "split" }>];
    // 580 are left: the head and 28 rows.
    expect(said(split)).toMatchObject({ did: "split", at: "rows", needs: 1220, room: 580, inner: { did: "move", whole: "row", needs: 20, room: 0, along: [] } });
    expect(on(pages[1]!, split.inner!.id)[0]!.textContent).toBe("Row 28. ");
    expect(on(pages[0]!, split.inner!.id)).toHaveLength(0);
    // Both halves are the same element.
    expect([pages[0]!, pages[1]!].map((page) => on(page, split.id)[0]!.dataset.split)).toEqual(["head", "tail"]);
    expect(new Set([pages[0]!, pages[1]!].map((page) => on(page, split.id)[0]!.dataset.traceCopy)).size).toBe(1);
  });

  it("says when a row went on only to keep another one company, or a table to keep its rows together", async () => {
    const last = await laid([words(1, 29), table(20)]);
    expect(last.decisions[0]!.map(said)).toMatchObject([{ did: "split", at: "rows", inner: { whole: "row", along: [expect.any(String)] } }]);
    expect(last.pages[1]!.querySelectorAll("tbody tr")).toHaveLength(2);
    app!.unmount();
    expect((await laid([words(1, 47), table(20)])).decisions[0]!.map(said)).toMatchObject([{ did: "move", whole: "row", along: 0 }]);
    app!.unmount();
    expect((await laid([words(1, 48), table(20)])).decisions[0]!.map(said)).toMatchObject([{ did: "move", whole: "first", inner: { whole: "row", needs: 20, room: 0 } }]);
  });

  it("says that headings went along inside a component, and that text was cut at a line", async () => {
    const { decisions } = await laid([words(1, 48), cmp("theme-list", { lines: 3 }), words(2, 47)]);
    // One line fits, which is the heading's.
    expect(decisions[0]!.map(said)).toMatchObject([{ did: "move", whole: "first", needs: 80, room: 20, inner: { along: [], inner: { whole: "headings", inner: { whole: "edge", along: [expect.any(String)] } } } }]);
    expect(decisions[1]!.map(said)).toMatchObject([{ did: "split", at: "text", needs: 940, room: 920 }]);
  });

  it("knows what a theme drew, with the line, the turn of the loop and what was known there", async () => {
    const ctx = context("print", { code }, { trace: true });
    const pages = await open([box(2), box(2)], { live: false, ctx }).settled();
    const lines = Array.from(pages[0]!.querySelectorAll<HTMLElement>(".box p"));
    expect(lines.map((e) => e.dataset.from)).toEqual(Array(4).fill("components/box.vue:2"));
    const ids = lines.map((e) => e.dataset.trace!);
    expect(ids.map((id) => id.split(" ").at(-1))).toEqual([0, 1, 0, 1].map((n) => `components/box.vue:2.3~${n}`));
    // The same block twice: only the copy tells them apart.
    expect(ids[0]).toBe(ids[2]);
    expect(new Set(lines.map((e) => e.closest<HTMLElement>("[data-trace-copy]")!.dataset.traceCopy)).size).toBe(2);
    const { turns, values } = ctx.trace!.drawn.get(ids[1]!)!;
    expect(turns).toEqual([{ names: [["n", 2]], n: 1, of: 2 }]);
    expect(values()).toEqual([["n", 2]]);
    expect(ctx.trace!.drawn.get(ids[1]!.split(" ").slice(0, -1).join(" "))!.component).toEqual({ name: "theme-box", values: { lines: 2 } });
    const footer = pages[0]!.querySelector<HTMLElement>("footer b")!;
    expect(footer.dataset.trace).toBe("footer@1 footer:1.9");
    expect(ctx.trace!.drawn.get("footer@1 footer:1.9")!.values()).toEqual([["page.number", 1]]);
  });

  it("stays right on the pages that are kept", async () => {
    const blocks = [...chapters(3, 6), box(30), box(31), ...chapters(3, 6)];
    const { settled, write, done, pages } = await laid(blocks, {}, "preview");
    const kept = [...pages];
    write(heading(2, "New"), ...blocks);
    const after = await settled(2);
    app!.unmount();
    const whole = open([heading(2, "New"), ...blocks], { ctx: context("preview", { code }, { trace: true }) });
    await whole.settled();
    expect(done[1]!.trace).toEqual(whole.done[0]!.trace);
    expect(after.some((e) => kept.includes(e))).toBe(true);
  });
});

function figure(caption: string): DocNode {
  return build.figure({ caption });
}
