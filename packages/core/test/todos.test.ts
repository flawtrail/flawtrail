import { addTexts } from "@flawtrail/i18n";
import { describe, expect, it } from "vitest";
import norwegian from "../../../locales/nb/reports.json" with { type: "json" };
import { DEFAULT_TODO_WORDS, build, defaultReportSections, docToMarkdown, emptySections, findTodos, findingTodos, markTodos, markdownToDoc, todoWords, todosIn, type DocNode } from "../src";

const words = todoWords(DEFAULT_TODO_WORDS);
const { doc, p, h, code } = build;
const text = (t: string, ...marks: string[]): DocNode => ({ type: "text", text: t, ...(marks.length && { marks: marks.map((type) => ({ type })) }) });
const para = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const br: DocNode = { type: "hardBreak" };
const inText = (s: string, w = words) => todosIn([text(s)], w).map((t) => t.text);

describe("TODOs in a text", () => {
  it("reads one from bracket to bracket, and a bare one to the end of its line", () => {
    expect(inText("Runs version [TODO: which one] of the gateway.")).toEqual(["[TODO: which one]"]);
    expect(inText("[TODO: ] and [FIXME] and [ TBD ]")).toEqual(["[TODO: ]", "[FIXME]", "[ TBD ]"]);
    expect(inText("[TODO: see [1] and [2]] is done")).toEqual(["[TODO: see [1] and [2]]"]);
    expect(inText("Fixed in 4.2. TODO: ask when  ")).toEqual(["TODO: ask when"]);
    expect(inText("[TODO: nobody closed it")).toEqual(["TODO: nobody closed it"]);
    expect(todosIn([text("One "), br, text("TBD a"), br, text("FIXME b")], words)).toEqual([
      { from: 5, to: 10, text: "TBD a" },
      { from: 11, to: 18, text: "FIXME b" },
    ]);
  });

  it("wants the whole word, in capitals", () => {
    expect(inText("The todo app, TODOS, a_TODO, ÅTODO and TODO2")).toEqual([]);
    expect(inText("(TODO)")).toEqual(["TODO)"]);
    expect(inText("XXXL and XXX", ["XXX"])).toEqual(["XXX"]);
    expect(inText("What now ??? (later)", ["???"])).toEqual(["??? (later)"]);
  });

  it("leaves code alone", () => {
    const d = doc(para(text("Send "), text("TODO", "code"), text(" twice")), code("bash", "# TODO: theirs"), para(text("[TODO: why "), text("a[0]]", "code"), text(" fails]")));
    expect(findTodos(d, words)).toEqual([{ from: 0, to: 23, text: "[TODO: why a[0]] fails]", path: [2] }]);
  });

  it("finds one that is partly bold, and counts what isn't text as one place", () => {
    const line = [text("At "), { type: "componentInline", attrs: { name: "field" } }, text(" ["), text("TODO", "bold"), text(": x]")];
    expect(todosIn(line, words)).toEqual([{ from: 5, to: 14, text: "[TODO: x]" }]);
  });

  it("says in which block, also in lists, tables and captions", () => {
    const d = doc(h(1, "Intro TODO"), { type: "bulletList", content: [{ type: "listItem", content: [p("Fine"), p("TBD")] }] }, { type: "figure", attrs: { caption: "The page [TODO: crop]" } });
    expect(findTodos(d, words).map((t) => [t.path, t.text])).toEqual([[[0], "TODO"], [[1, 0, 1], "TBD"], [[2], "[TODO: crop]"]]);
    expect(findTodos(null, words)).toEqual([]);
  });

  it("goes through a finding's sections in their order", () => {
    expect(findingTodos({ recommendation: doc(p("TODO: fix")), description: doc(p("[TODO: a] [TODO: b]")), impact: null }, words).map((t) => `${t.section} ${t.text}`)).toEqual(["description [TODO: a]", "description [TODO: b]", "recommendation TODO: fix"]);
  });

  it("knows which sections are empty, and that a picture isn't nothing", () => {
    const picture = doc({ type: "figure", attrs: { assetId: "a", caption: "" } });
    expect(emptySections({ description: doc(p("Text")), impact: doc(p("  ")), steps: picture })).toEqual(["impact", "recommendation"]);
  });

  it("looks for the words that the organisation uses, or for none", () => {
    expect(todoWords(" TODO,, PENDING ,TODO")).toEqual(["TODO", "PENDING"]);
    expect(inText("PENDING: a TODO", todoWords("PENDING"))).toEqual(["PENDING: a TODO"]);
    expect(todoWords(" , ")).toEqual([]);
    expect(inText("TODO", [])).toEqual([]);
  });

  it("is the same after Markdown and back", () => {
    const d = doc(p("Version [TODO: which one] of it"), p("TODO: ask them"));
    const back = markdownToDoc(docToMarkdown(d));
    expect(findTodos(back, words).map((t) => t.text)).toEqual(["[TODO: which one]", "TODO: ask them"]);
  });

  it("marks it for whoever draws the text, and changes nothing else", () => {
    const line = [text("a [TO"), text("DO] b", "bold"), br, text("c")];
    expect(markTodos(line, words)).toEqual([text("a "), text("[TO", "todo"), text("DO]", "bold", "todo"), text(" b", "bold"), br, text("c")]);
    expect(markTodos(line, [])).toBe(line);
    expect(markTodos(undefined, words)).toEqual([]);
  });

  it("is quick also when a text has nothing else in it", () => {
    const started = performance.now();
    const line = [text("[TODO] ".repeat(50_000)), text("[TODO ".repeat(50_000))];
    expect(todosIn(line, words)).toHaveLength(50_001);
    expect(markTodos(line, words).length).toBeGreaterThan(100_000);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("is what a new report asks its author to write", () => {
    const found = defaultReportSections().map((s) => findTodos(s.content, words).map((t) => t.text.slice(0, 16)));
    expect(found).toEqual([["[TODO: Summarise"], ["[TODO: Describe "], [], [], []]);
  });

  it("is that in the language of the report too, with the same components and roles", () => {
    addTexts("nb", "reports", norwegian);
    const nb = defaultReportSections("nb");
    expect(nb.map((s) => s.title)).toEqual(["Sammendrag", "Omfang og fremgangsmåte", "Oversikt over funn", "Funn", "Alvorlighetsgrader"]);
    expect(nb.map((s) => findTodos(s.content, words).length)).toEqual([1, 1, 0, 0, 0]);
    const shape = (of: ReturnType<typeof defaultReportSections>) => of.map((s) => [s.role, s.content.content!.map((b) => [b.type, b.attrs?.name])]);
    expect(shape(nb)).toEqual(shape(defaultReportSections()));
  });
});
