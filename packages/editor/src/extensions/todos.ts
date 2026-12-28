import { Extension, type Editor } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { lineOf, todosIn, type DocNode } from "@flawtrail/core";

// Highlights what somebody still has to write. As with spelling these are decorations:
// a TODO is the word in the text, and nothing is added to the document.

export interface TodosOptions {
  /** Which words count. None: nothing is highlighted. */
  words: () => string[];
}

const key = new PluginKey<DecorationSet>("todos");

/** The TODOs in the document, in the order of findTodos in core. */
const todosOf = (state: EditorState): Decoration[] => (key.getState(state)?.find() ?? []).sort((a, b) => a.from - b.from);

/** The organisation counts other words now. */
export function refreshTodos(editor: Editor): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, true));
}

/** Goes to one of them, counted from 0, and selects it: whoever types then writes over it. */
export function goToTodo(editor: Editor, n: number): boolean {
  const todo = todosOf(editor.state)[n];
  if (!todo) return false;
  const { doc, tr } = editor.state;
  const picture = doc.nodeAt(todo.from)?.type.name === "figure";
  editor.view.dispatch(tr.setSelection(picture ? NodeSelection.create(doc, todo.from) : TextSelection.create(doc, todo.from, todo.to)));
  editor.view.focus();
  const at = editor.view.domAtPos(todo.from).node;
  const el = picture ? editor.view.nodeDOM(todo.from) : at;
  (el instanceof HTMLElement ? el : el?.parentElement)?.scrollIntoView({ block: "center" });
  return true;
}

function todosPlugin({ words }: TodosOptions): Plugin<DecorationSet> {
  type Found = { from: number; to: number }[];
  // Blocks that didn't change are the same objects from one state to the next.
  let known = new WeakMap<PmNode, Found>();

  function decorate(doc: PmNode): DecorationSet {
    const out: Decoration[] = [];
    doc.descendants((node, pos) => {
      const picture = node.type.name === "figure";
      if (!node.isTextblock && !picture) return true;
      let found = known.get(node);
      if (!found) known.set(node, (found = todosIn(lineOf(node.toJSON() as DocNode), words())));
      // A caption is typed in a field of its own, so all of it is highlighted.
      if (picture) out.push(...found.map(() => Decoration.node(pos, pos + node.nodeSize, { class: "sk-todo-caption" })));
      else out.push(...found.map((t) => Decoration.inline(pos + 1 + t.from, pos + 1 + t.to, { class: "sk-todo" })));
      return false;
    });
    return DecorationSet.create(doc, out);
  }

  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, { doc }) => decorate(doc),
      apply(tr, old) {
        if (tr.getMeta(key)) known = new WeakMap();
        else if (!tr.docChanged) return old;
        return decorate(tr.doc);
      },
    },
    props: { decorations: (state) => key.getState(state) },
  });
}

export const Todos = Extension.create<TodosOptions>({
  name: "todos",
  addOptions: () => ({ words: () => [] }),
  addProseMirrorPlugins() {
    return [todosPlugin(this.options)];
  },
});
