// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import type { DocNode } from "@flawtrail/core";
import { schemaExtensions } from "../src/schema";
import { hasHeader, moveNode, neighbour, resizeColumn } from "../src/selection";

// What can be dragged in a text has another way too.

let editor: Editor;
const p = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const cell = (type: string, text: string, attrs = {}): DocNode => ({ type, attrs, content: [p(text)] });
const row = (...content: DocNode[]): DocNode => ({ type: "tableRow", content });
const picture: DocNode = { type: "figure", attrs: { assetId: "a", caption: "Login" } };
const open = (...content: DocNode[]) => (editor = new Editor({ element: document.createElement("div"), extensions: schemaExtensions({ trailingNode: false }), content: { type: "doc", content } }));
const types = () => (editor.getJSON() as DocNode).content!.map((n) => n.type);
/** The cursor into the text that says this. */
function into(text: string) {
  editor.state.doc.descendants((n, pos) => void (n.text === text && editor.commands.setTextSelection(pos)));
}
const widths = () => {
  const all: unknown[] = [];
  editor.state.doc.descendants((n) => void (/^table(Cell|Header)$/.test(n.type.name) && all.push(n.attrs.colwidth)));
  return all;
};
afterEach(() => editor.destroy());

describe("a block", () => {
  it("changes places with the one above or below, and no further than the ends", () => {
    open(p("One"), picture, p("Two"));
    moveNode(editor, 5, -1);
    expect(types()).toEqual(["figure", "paragraph", "paragraph"]);
    expect(neighbour(editor, 0, -1)).toBeNull();
    moveNode(editor, 0, -1);
    expect(types()).toEqual(["figure", "paragraph", "paragraph"]);
    moveNode(editor, 0, 1);
    moveNode(editor, editor.state.selection.from, 1);
    expect(types()).toEqual(["paragraph", "paragraph", "figure"]);
  });
});

describe("a column", () => {
  it("gets wider and narrower in every row, down to where it can still be read", () => {
    open({ type: "table", content: [row(cell("tableHeader", "a", { colwidth: [100] }), cell("tableHeader", "b")), row(cell("tableCell", "c", { colwidth: [100] }), cell("tableCell", "d"))] });
    into("c");
    expect(resizeColumn(editor, 1)).toBe(true);
    expect(widths()).toEqual([[132], null, [132], null]);
    for (let i = 0; i < 5; i++) resizeColumn(editor, -1);
    expect(widths()).toEqual([[48], null, [48], null]);
    into("d");
    expect(resizeColumn(editor, 1), "the last one takes what is left").toBe(false);
  });
  it("is found below a cell that takes two", () => {
    open({ type: "table", content: [row(cell("tableHeader", "both", { colspan: 2 }), cell("tableHeader", "z")), row(cell("tableCell", "x", { colwidth: [80] }), cell("tableCell", "y", { colwidth: [90] }), cell("tableCell", "w"))] });
    into("y");
    resizeColumn(editor, 1);
    expect(widths()).toEqual([[80, 122], null, [80], [122], null]);
  });
});

it("a table says whether its first row and column are headings", () => {
  open({ type: "table", content: [row(cell("tableHeader", "a"), cell("tableHeader", "b")), row(cell("tableCell", "c"), cell("tableCell", "d"))] }, p("Out"));
  into("d");
  expect([hasHeader(editor, "row"), hasHeader(editor, "column")]).toEqual([true, false]);
  into("Out");
  expect([hasHeader(editor, "row"), resizeColumn(editor, 1)]).toEqual([false, false]);
});
