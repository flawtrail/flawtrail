// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import * as Y from "yjs";
import { build, type DocNode } from "@flawtrail/core";
import { FRAGMENT, fragmentToJson, jsonToYDoc, normalizeDocument } from "../src/collab";
import { liveText } from "../src/extensions/live-text";
import { schemaExtensions } from "../src/schema";
import { startOfText } from "../src/selection";

// A shared text in a real editor, from the moment it opens.

const { doc, p, h, ul, ol, code, cmp, figure } = build;
const steps = ol("Sign in", "Refund it");
const texts: Record<string, DocNode[]> = {
  "an empty text": [p()],
  "a paragraph": [p("One"), p("Two")],
  "a heading": [h(2, "One"), p("Two")],
  "a list": [steps],
  "a list last": [p("One"), ul("a", "b")],
  "a numbered list last": [p("One"), steps],
  "code first": [code("bash", "id"), p("One")],
  "a component first": [cmp("severity-summary", {}), p("One")],
  "only a component": [cmp("findings-table", {})],
  "a picture first": [figure({ src: "/x.png", caption: "Map", width: 60 }), p("One")],
};

let editor: Editor;
let shared: Y.Doc;
const said = vi.spyOn(console, "warn");
beforeEach(() => void said.mockReset());
afterEach(() => editor.destroy());

function open(blocks: DocNode[] | null) {
  shared = blocks ? jsonToYDoc(normalizeDocument(doc(...blocks))) : new Y.Doc();
  const element = document.body.appendChild(document.createElement("div"));
  editor = new Editor({ element, extensions: [...schemaExtensions({ history: false, trailingNode: false }), liveText(shared, FRAGMENT)] });
}
/** ProseMirror warns of a cursor beside the text only once, so each case is looked at here too. */
const inText = () => !(editor.state.selection instanceof TextSelection) || editor.state.selection.$head.parent.inlineContent;
const stored = () => fragmentToJson(shared.getXmlFragment(FRAGMENT));

describe("a shared text", () => {
  it.each(Object.keys(texts))("opens with %s, and the cursor in it", (name) => {
    open(texts[name]!);
    expect(editor.getJSON()).toEqual(normalizeDocument(doc(...texts[name]!)));
    expect(inText()).toBe(true);
    editor.view.dispatch(editor.state.tr.setSelection(startOfText(editor.state.doc)));
    expect(inText()).toBe(true);
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
    expect(said).not.toHaveBeenCalled();
    // Looking at it changes nothing.
    expect(stored()).toEqual(normalizeDocument(doc(...texts[name]!)));
  });

  it("opens before there is any text in it", () => {
    open(null);
    expect(editor.getText()).toBe("");
    expect(shared.getXmlFragment(FRAGMENT)).toHaveLength(0);
    editor.commands.insertContent("First words");
    expect(stored()).toMatchObject({ content: [{ type: "paragraph", content: [{ text: "First words" }] }] });
    expect(said).not.toHaveBeenCalled();
  });

  it("goes both ways, and undo takes back only what was written here", () => {
    open([steps, p("Then")]);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " wait");
    expect(stored()).toMatchObject({ content: [{ type: "orderedList" }, { content: [{ text: "Then wait" }] }] });

    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(shared));
    const paragraph = other.getXmlFragment(FRAGMENT).get(1) as Y.XmlElement;
    (paragraph.get(0) as Y.XmlText).insert(0, "And ");
    Y.applyUpdate(shared, Y.encodeStateAsUpdate(other));
    expect(editor.state.doc.lastChild!.textContent).toBe("And Then wait");

    editor.commands.undo();
    expect(editor.state.doc.lastChild!.textContent).toBe("And Then");
    editor.commands.undo();
    expect(editor.state.doc.childCount).toBe(2);
  });
});
