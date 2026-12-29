import { onBeforeUnmount, shallowRef, watch, type Ref, type ShallowRef } from "vue";
import type { Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { isInTable, selectionCell, TableMap } from "@tiptap/pm/tables";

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

/** The block beside the node at `pos`, above or below, that it can change places with. */
export function neighbour(editor: Editor, pos: number, d: -1 | 1): PmNode | null {
  const at = editor.state.doc.resolve(pos);
  return at.nodeAfter?.isBlock ? at.parent.maybeChild(at.index() + d) : null;
}

/** Moves a block one place up or down, as dragging it does. */
export function moveNode(editor: Editor, pos: number, d: -1 | 1): void {
  const node = editor.state.doc.nodeAt(pos);
  const other = neighbour(editor, pos, d);
  if (!node || !other) return;
  const to = pos + d * other.nodeSize;
  const tr = editor.state.tr.delete(pos, pos + node.nodeSize).insert(to, node);
  editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, to)).scrollIntoView());
}

/** Set attributes on the node at `pos` (keeps the selection on it). */
export function setNodeAttrs(editor: Editor, pos: number, attrs: Record<string, unknown>): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}

/** Whether the first row, or the first column, of the table with the cursor in it is a heading. */
export function hasHeader(editor: Editor, along: "row" | "column"): boolean {
  if (!isInTable(editor.state)) return false;
  const table = selectionCell(editor.state).node(-1);
  const cells = along === "row" ? table.child(0).children : table.children.map((r) => r.child(0));
  return cells.every((c) => c.type.name === "tableHeader");
}

const COLUMN_MIN = 48;
const COLUMN_STEP = 32;
/** Makes the column with the cursor in it wider or narrower, as dragging its edge does. The last one takes what is left. */
export function resizeColumn(editor: Editor, d: -1 | 1, dry = false): boolean {
  const { state, view } = editor;
  if (!isInTable(state)) return false;
  const $cell = selectionCell(state);
  const table = $cell.node(-1);
  const start = $cell.start(-1);
  const map = TableMap.get(table);
  const column = map.colCount($cell.pos - start) + Number($cell.nodeAfter!.attrs.colspan) - 1;
  if (column === map.width - 1) return false;
  if (dry) return true;
  const { colspan, colwidth } = $cell.nodeAfter!.attrs as { colspan: number; colwidth: number[] | null };
  const now = colwidth?.at(-1) || (view.nodeDOM($cell.pos) as HTMLElement).offsetWidth / colspan;
  const width = Math.max(COLUMN_MIN, Math.round(now + d * COLUMN_STEP));
  const tr = state.tr;
  for (const at of new Set(map.cellsInRect({ left: column, right: column + 1, top: 0, bottom: map.height }))) {
    const { attrs } = table.nodeAt(at)!;
    const widths: number[] = attrs.colwidth?.slice() ?? Array(attrs.colspan).fill(0);
    widths[column - map.colCount(at)] = width;
    tr.setNodeMarkup(start + at, null, { ...attrs, colwidth: widths });
  }
  view.dispatch(tr);
  return true;
}
