import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { SPELLING_MAX_CHARS, type SpellingIssue } from "@flawtrail/core";
import { BLOCK_SEPARATOR, checkableText, hasWords, issuesPerText, textBlocks } from "../spelling-text";

// Spelling and grammar marks. They are decorations: the document, what is
// saved and what others see never change until someone picks a correction.
//
// Results are kept per block text, not per position. A colleague's edit
// replaces the whole document in one step, which no position survives, but
// the blocks that didn't change find their results again by their text.

export interface SpellingOptions {
  /** Whether to check at all: the person's switch, the language, read-only text. */
  enabled: () => boolean;
  check: (text: string, signal: AbortSignal) => Promise<SpellingIssue[]>;
  isIgnored: (issue: SpellingIssue, words: string) => boolean;
  /** Someone clicked a marked word, or stepped to it with F7. */
  onOpen: (mark: SpellingMark, fromKeyboard: boolean) => void;
  /** F7 found nothing. */
  onNone: () => void;
}

/** An issue at its place in the document. */
export interface SpellingMark {
  from: number;
  to: number;
  words: string;
  issue: SpellingIssue;
}

interface State {
  /** False while the checker is off or unreachable; the browser's own takes over. */
  active: boolean;
  marks: DecorationSet;
  /** Where the caret stood after the last edit: the word being typed isn't marked yet. */
  typingAt: number | null;
}

const PAUSE_MS = 700;
const RETRY_MS = 30_000;
/** Text per request: small enough for a quick answer when a long report opens. */
const BATCH_CHARS = 5_000;

const key = new PluginKey<State>("spelling");

/** What "Ignore" remembers: the word, or for grammar the rule together with the phrase. */
export function ignoreKey(issue: SpellingIssue, words: string): string {
  return issue.kind === "spelling" ? words.toLowerCase() : `${issue.rule}:${words.toLowerCase()}`;
}

const toMark = (d: Decoration): SpellingMark => ({ from: d.from, to: d.to, words: d.spec.words as string, issue: d.spec.issue as SpellingIssue });

function decorate({ from, to, words, issue }: SpellingMark): Decoration {
  return Decoration.inline(from, to, { class: "sk-ed-issue", "data-kind": issue.kind, "aria-invalid": issue.kind === "spelling" ? "spelling" : "grammar" }, { words, issue });
}

/** The marks in the document, in reading order. */
export function spellingMarks(state: EditorState): SpellingMark[] {
  return (key.getState(state)?.marks.find() ?? []).map(toMark).sort((a, b) => a.from - b.from);
}

/** Look again at the person's switch and ignored words. */
export function refreshSpelling(editor: Editor): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, true));
}

/** Put a suggestion in place of the marked words, keeping their formatting and comment anchors. */
export function correctSpelling(editor: Editor, mark: SpellingMark, replacement: string): void {
  const { state } = editor;
  const tr = state.tr.replaceWith(mark.from, mark.to, state.schema.text(replacement, state.doc.nodeAt(mark.from)?.marks));
  editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, mark.from + replacement.length)));
  editor.view.focus();
}

function spellingPlugin(options: SpellingOptions): Plugin<State> {
  /** Finished checks by block text. */
  const results = new Map<string, SpellingIssue[]>();
  // Blocks that didn't change are the same objects from one state to the next.
  const texts = new WeakMap<PmNode, string>();
  let failed = false;

  function textOf(block: PmNode): string {
    let text = texts.get(block);
    if (text === undefined) texts.set(block, (text = checkableText(block)));
    return text;
  }

  /** Marks from finished checks; blocks still waiting for theirs keep the old marks that still fit. */
  function marksFor(doc: PmNode, old: DecorationSet, typingAt: number | null): DecorationSet {
    const out: Decoration[] = [];
    for (const { node, start } of textBlocks(doc)) {
      const text = textOf(node);
      const known = results.get(text);
      const marks = known
        ? known.map((issue) => ({ issue, from: start + issue.offset, to: start + issue.offset + issue.length, words: text.slice(issue.offset, issue.offset + issue.length) }))
        : old
            .find(start, start + text.length)
            .map(toMark)
            .filter((m) => text.slice(m.from - start, m.to - start) === m.words && !/[\p{L}\p{N}]/u.test(text[m.to - start] ?? ""));
      for (const m of marks) if (m.to !== typingAt && !options.isIgnored(m.issue, m.words)) out.push(decorate(m));
    }
    return DecorationSet.create(doc, out);
  }

  /** Block texts without a result, each once. */
  function unchecked(doc: PmNode): string[] {
    const found = new Set<string>();
    for (const { node } of textBlocks(doc)) {
      const text = textOf(node);
      // A paragraph longer than the server takes is left alone.
      if (!results.has(text) && hasWords(text) && text.length <= SPELLING_MAX_CHARS) found.add(text);
    }
    return [...found];
  }

  function watchDocument(view: EditorView) {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let retryAt = 0;

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => void run(), Math.max(PAUSE_MS, retryAt - Date.now()));
    }

    function show() {
      // Redrawing under an input method would break the word being composed.
      if (view.composing) schedule();
      else view.dispatch(view.state.tr.setMeta(key, true));
    }

    async function run() {
      if (running || !options.enabled()) return;
      const todo = unchecked(view.state.doc);
      if (!todo.length) return show();
      running = true;
      try {
        while (todo.length && options.enabled()) {
          const batch = [todo.shift()!];
          let size = batch[0]!.length;
          while (todo.length && size + todo[0]!.length + BLOCK_SEPARATOR.length <= BATCH_CHARS) {
            size += todo[0]!.length + BLOCK_SEPARATOR.length;
            batch.push(todo.shift()!);
          }
          const issues = await options.check(batch.join(BLOCK_SEPARATOR), abort.signal);
          if (abort.signal.aborted) return;
          issuesPerText(batch, issues).forEach((found, i) => results.set(batch[i]!, found));
          failed = false;
          show();
        }
        // Results for text that is gone would only pile up.
        const current = new Set(textBlocks(view.state.doc).map(({ node }) => textOf(node)));
        for (const text of results.keys()) if (!current.has(text)) results.delete(text);
      } catch {
        if (abort.signal.aborted) return;
        failed = true;
        retryAt = Date.now() + RETRY_MS;
        show();
      } finally {
        running = false;
      }
      // Typed meanwhile, or waiting for the checker to come back.
      if (unchecked(view.state.doc).length) schedule();
    }

    schedule();
    return {
      update(_: EditorView, before: EditorState) {
        if (view.state.doc !== before.doc || (key.getState(view.state)?.active && !key.getState(before)?.active)) schedule();
      },
      destroy() {
        clearTimeout(timer);
        abort.abort();
      },
    };
  }

  return new Plugin<State>({
    key,
    state: {
      init: () => ({ active: options.enabled(), marks: DecorationSet.empty, typingAt: null }),
      apply(tr, old) {
        const typingAt = tr.docChanged ? (tr.selection.empty ? tr.selection.head : null) : tr.selectionSet ? null : old.typingAt;
        if (!tr.docChanged && !tr.getMeta(key) && typingAt === old.typingAt) return old;
        const active = options.enabled() && !failed;
        return { active, typingAt, marks: active ? marksFor(tr.doc, old.marks.map(tr.mapping, tr.doc), typingAt) : DecorationSet.empty };
      },
    },
    props: {
      decorations: (state) => key.getState(state)?.marks,
      // One checker at a time, or words would be underlined twice.
      attributes: (state) => ({ spellcheck: key.getState(state)?.active ? "false" : "true" }),
      handleClick(view, pos, event) {
        if (event.button !== 0 || !(event.target as HTMLElement).closest(".sk-ed-issue")) return false;
        const mark = spellingMarks(view.state).find((m) => m.from <= pos && pos <= m.to);
        if (mark) options.onOpen(mark, false);
        return false;
      },
    },
    view: watchDocument,
  });
}

export const Spelling = Extension.create<SpellingOptions>({
  name: "spelling",

  addOptions() {
    return { enabled: () => false, check: async () => [], isIgnored: () => false, onOpen: () => {}, onNone: () => {} };
  },

  addKeyboardShortcuts() {
    return {
      // As in word processors: step to the next marked word and open it.
      F7: ({ editor }) => {
        if (!key.getState(editor.state)?.active) return false;
        const marks = spellingMarks(editor.state);
        const caret = editor.state.selection.head;
        const next = marks.find((m) => m.to > caret) ?? marks[0];
        if (next) {
          editor.commands.setTextSelection(next.to);
          editor.commands.scrollIntoView();
          this.options.onOpen(next, true);
        } else this.options.onNone();
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [spellingPlugin(this.options)];
  },
});
