// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { build, findTodos, type DocNode } from "@flawtrail/core";
import { todoItem } from "../src/blocks";
import { Todos, goToTodo, refreshTodos } from "../src/extensions/todos";
import { schemaExtensions } from "../src/schema";

// The highlight in a real editor.

const { doc, p, code } = build;
let editor: Editor;
let words: string[];

function open(...blocks: DocNode[]) {
  words = ["TODO", "TBD"];
  const element = document.body.appendChild(document.createElement("div"));
  editor = new Editor({ element, extensions: [...schemaExtensions({ trailingNode: false }), Todos.configure({ words: () => words })], content: doc(...blocks) });
}
const highlighted = () => [...editor.view.dom.querySelectorAll(".sk-todo")].map((e) => e.textContent);
const selected = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
afterEach(() => editor.destroy());

describe("TODOs in the editor", () => {
  it("highlights them as they are written, and adds nothing to the document", () => {
    open(p("Runs [TODO: which] of it"), code("bash", "# TODO: theirs"), p("Fine"));
    const before = JSON.stringify(editor.getJSON());
    expect(highlighted()).toEqual(["[TODO: which]"]);
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, { type: "text", text: " TBD" });
    expect(highlighted()).toEqual(["[TODO: which]", "TBD"]);
    editor.commands.undo();
    editor.commands.setContent(doc(p("Done")));
    expect(highlighted()).toEqual([]);
  });

  it("highlights a picture with one in its caption", () => {
    open({ type: "figure", attrs: { assetId: "a", caption: "The page [TODO: crop]" } });
    expect(editor.view.dom.querySelector(".sk-todo-caption")).not.toBeNull();
  });

  it("looks again when the organisation chooses other words", () => {
    open(p("TODO: this"), p("PENDING: that"));
    words = ["PENDING"];
    refreshTodos(editor);
    expect(highlighted()).toEqual(["PENDING: that"]);
  });

  it("goes to each of them in the order of the text", () => {
    open(p("One [TODO: a] and [TODO: b]"), p("TBD"));
    const all = findTodos(editor.getJSON() as DocNode, words).map((t) => t.text);
    expect(all.map((_, i) => (goToTodo(editor, i), selected()))).toEqual(all);
    expect(goToTodo(editor, 3)).toBe(false);
  });

  it("is put in the middle of a sentence by /todo, ready for the note", () => {
    open(p("It runs version /todo of the gateway."));
    const from = 1 + "It runs version ".length;
    const [item] = todoItem(words);
    item!.run(editor, { from, to: from + "/todo".length });
    editor.commands.insertContent("which one");
    expect(editor.getText()).toBe("It runs version [TODO: which one] of the gateway.");
    expect(highlighted()).toEqual(["[TODO: which one]"]);
    expect(todoItem([])).toEqual([]);
  });
});
