import { onBeforeUnmount, shallowRef, watch, type Ref, type ShallowRef } from "vue";
import type { Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Selection } from "@tiptap/pm/state";

export interface SelectedNode {
  type: string;
  pos: number;
  attrs: Record<string, unknown>;
}

/** The atom node (component, figure, page break) that is selected, if any. Reactive. */
export function useSelectedNode(editor: Ref<Editor | null | undefined>): ShallowRef<SelectedNode | null> {
  const selected = shallowRef<SelectedNode | null>(null);
  let off: (() => void) | null = null;

  const read = (e: Editor) => {
    const sel = e.state.selection;
    if (sel instanceof NodeSelection) {
      const n = sel.node;
      const prev = selected.value;
      if (!prev || prev.pos !== sel.from || prev.type !== n.type.name || prev.attrs !== n.attrs) {
        selected.value = { type: n.type.name, pos: sel.from, attrs: n.attrs as Record<string, unknown> };
      }
    } else if (selected.value) {
      selected.value = null;
    }
  };

  watch(
    editor,
    (e) => {
      off?.();
      off = null;
      if (!e) return;
      const h = () => read(e);
      e.on("selectionUpdate", h);
      e.on("transaction", h);
      off = () => {
        e.off("selectionUpdate", h);
        e.off("transaction", h);
      };
      read(e);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => off?.());
  return selected;
}

/** Where the cursor is before anybody clicked. On its own an editor selects a component that comes first, and what is typed then would take its place. */
export function startOfText(doc: PmNode): Selection {
  const start = doc.resolve(0);
  return Selection.findFrom(start, 1, true) ?? new GapCursor(start);
}

/** Set attributes on the node at `pos` (keeps the selection on it). */
export function setNodeAttrs(editor: Editor, pos: number, attrs: Record<string, unknown>): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}
