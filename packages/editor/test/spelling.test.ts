// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import type { SpellingIssue } from "@flawtrail/core";
import { schemaExtensions } from "../src/schema";
import { Spelling, correctSpelling, ignoreKey, refreshSpelling, spellingMarks } from "../src/extensions/spelling";

// The marks in a real editor, with a checker that knows one mistake: "teh".
const find = (text: string): SpellingIssue[] => [...text.matchAll(/\bteh\b/g)].map((m) => ({ offset: m.index, length: 3, kind: "spelling", rule: "R", label: "", message: "", replacements: ["the"] }));

let editor: Editor;
let enabled: boolean;
let ignored: Set<string>;
const check = vi.fn(async (text: string) => find(text));

function open(...paragraphs: string[]) {
  editor = new Editor({
    element: document.createElement("div"),
    extensions: [...schemaExtensions({ trailingNode: false }), Spelling.configure({ enabled: () => enabled, check, isIgnored: (i, words) => ignored.has(ignoreKey(i, words)) })],
    content: { type: "doc", content: paragraphs.map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) },
  });
}
const pause = () => vi.advanceTimersByTimeAsync(1000);
const marked = () => spellingMarks(editor.state).map((m) => `${m.from}:${editor.state.doc.textBetween(m.from, m.to)}`);
const browserChecks = () => editor.view.dom.getAttribute("spellcheck");

beforeEach(() => {
  vi.useFakeTimers();
  enabled = true;
  ignored = new Set();
  check.mockReset().mockImplementation(async (text) => find(text));
});
afterEach(() => {
  editor.destroy();
  vi.useRealTimers();
});

describe("spelling marks", () => {
  it("marks mistakes without changing the document", async () => {
    open("teh cat", "all good");
    const before = JSON.stringify(editor.getJSON());
    await pause();
    expect(marked()).toEqual(["1:teh"]);
    expect(editor.view.dom.querySelector(".sk-ed-issue")?.textContent).toBe("teh");
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    expect(browserChecks()).toBe("false");
  });

  it("checks only the blocks that changed", async () => {
    open("teh cat", "second");
    await pause();
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " line");
    await pause();
    expect(check.mock.calls.map(([t]) => t)).toEqual(["teh cat\n\nsecond", "second line"]);
  });

  it("moves marks with the text, and drops them when the word changes", async () => {
    open("so teh cat");
    await pause();
    editor.commands.insertContentAt(1, "And ");
    expect(marked()).toEqual(["8:teh"]);
    editor.commands.insertContentAt(11, "m");
    expect(marked()).toEqual([]);
  });

  it("keeps marks when a colleague's edit replaces the whole document", async () => {
    open("teh cat", "second");
    await pause();
    const next = ["teh cat", "second, edited"].map((t) => editor.schema.node("paragraph", null, editor.schema.text(t)));
    editor.view.dispatch(editor.state.tr.replace(0, editor.state.doc.content.size, new Slice(Fragment.from(next), 0, 0)));
    expect(marked()).toEqual(["1:teh"]);
  });

  it("leaves the word at the caret alone while it is being typed", async () => {
    open("cat ");
    editor.commands.focus("end");
    editor.view.dispatch(editor.state.tr.insertText("teh"));
    await pause();
    expect(marked()).toEqual([]);
    editor.view.dispatch(editor.state.tr.insertText(" "));
    await pause();
    expect(marked()).toEqual(["5:teh"]);
  });

  it("ignores what the person chose to ignore", async () => {
    open("teh cat");
    await pause();
    ignored = new Set(["teh"]);
    refreshSpelling(editor);
    expect(marked()).toEqual([]);
  });

  it("corrects a word and keeps its formatting and comment", async () => {
    open("teh cat");
    editor.chain().setTextSelection({ from: 1, to: 4 }).setBold().setComment("t1").run();
    await pause();
    correctSpelling(editor, spellingMarks(editor.state)[0]!, "the");
    const first = editor.state.doc.firstChild!.firstChild!;
    expect(first.text).toBe("the");
    expect(first.marks.map((m) => m.type.name).sort()).toEqual(["bold", "comment"]);
  });
});

describe("when there is no checker", () => {
  it("sends nothing and leaves spelling to the browser", async () => {
    enabled = false;
    open("teh cat");
    await pause();
    expect(check).not.toHaveBeenCalled();
    expect(browserChecks()).toBe("true");
  });

  it("starts and stops with the switch", async () => {
    enabled = false;
    open("teh cat");
    enabled = true;
    refreshSpelling(editor);
    await pause();
    expect(marked()).toHaveLength(1);
    enabled = false;
    refreshSpelling(editor);
    expect(marked()).toEqual([]);
    expect(browserChecks()).toBe("true");
  });

  it("hands over to the browser when the server is down, and comes back", async () => {
    check.mockRejectedValueOnce(new Error("502"));
    open("teh cat");
    await pause();
    expect(browserChecks()).toBe("true");
    await pause();
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(marked()).toEqual(["1:teh"]);
    expect(browserChecks()).toBe("false");
  });
});
