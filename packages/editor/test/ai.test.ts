// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import type { DocNode } from "@flawtrail/core";
import { schemaExtensions } from "../src/schema";
import { replaceWrittenText, writtenText } from "../src/ai";

// A new summary takes the place of the old text of its section, and of nothing else there.

let editor: Editor;
const p = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const item = (...content: DocNode[]): DocNode => ({ type: "listItem", content });
const list = (...items: DocNode[]): DocNode => ({ type: "bulletList", content: items });
const overview: DocNode = { type: "componentBlock", attrs: { name: "severity-summary", props: {} } };
const code: DocNode = { type: "codeBlock", content: [{ type: "text", text: "id=1" }] };
const open = (...content: DocNode[]) => (editor = new Editor({ element: document.createElement("div"), extensions: schemaExtensions({ trailingNode: false }), content: { type: "doc", content } }));
const blocks = () => (editor.getJSON() as DocNode).content!.map((n) => (n.type === "componentBlock" ? `<${n.attrs!.name}>` : `${n.type}: ${JSON.stringify(n).match(/"text":"([^"]*)"/g)?.map((t) => t.slice(8, -1)).join("|") ?? ""}`));
afterEach(() => editor.destroy());

describe("replacing what is written in a section", () => {
  it("takes the place of the text, around the components that stay", () => {
    open(p("Old opening."), list(item(p("Old point."))), overview, p("Old ending."));
    replaceWrittenText(editor, "New opening.\n\nNew ending.");
    expect(blocks()).toEqual(["paragraph: New opening.", "paragraph: New ending.", "<severity-summary>"]);
  });
  it("is one step to undo", () => {
    open(p("Old opening."), overview, p("Old ending."));
    replaceWrittenText(editor, "New.");
    editor.commands.undo();
    expect(blocks()).toEqual(["paragraph: Old opening.", "<severity-summary>", "paragraph: Old ending."]);
  });
  it("leaves code alone, also inside a list", () => {
    open(p("Old."), code, list(item(p("With code"), code)));
    replaceWrittenText(editor, "New.");
    expect(blocks()).toEqual(["paragraph: New.", "codeBlock: id=1", "bulletList: With code|id=1"]);
  });
  it("goes first where nothing is written", () => {
    open(overview);
    replaceWrittenText(editor, "New.");
    expect(blocks()).toEqual(["paragraph: New.", "<severity-summary>"]);
  });
  it("changes nothing without an answer", () => {
    open(p("Old."), overview);
    replaceWrittenText(editor, "  ");
    expect(blocks()).toEqual(["paragraph: Old.", "<severity-summary>"]);
  });
  it("sends what somebody wrote, and nothing of the components", () => {
    open(p("Opening."), overview, list(item(p("Point."))), p(" "));
    expect(writtenText(editor)).toBe("Opening.\n\n- Point.");
  });
});
