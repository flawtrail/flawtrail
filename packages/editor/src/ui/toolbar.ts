import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";

// The toolbars from the keyboard. Alt+F10 goes from the text to the one that is there, the arrow keys
// walk through it and Escape goes back, as in other editors.

const BUTTONS = "button:enabled, select, input";
const inside = (bar: Element) => [...bar.querySelectorAll<HTMLElement>(BUTTONS)].filter((b) => b.checkVisibility({ visibilityProperty: true }));

/** What belongs to where the cursor is: the toolbar over a selection, a table or a figure, or the button of a callout or code block. */
export function toToolbar(editor: Editor): boolean {
  const { selection } = editor.state;
  const at = selection instanceof NodeSelection ? editor.view.nodeDOM(selection.from) : editor.view.domAtPos(selection.from).node;
  const here = at instanceof Element ? at : at?.parentElement;
  const bars = [
    selection instanceof NodeSelection ? here : null,
    ...(editor.view.dom.parentElement?.querySelectorAll(":scope > * .sk-ed-bubble, :scope > .sk-ed-bubble") ?? []),
    here?.closest(".sk-ed-callout, .sk-ed-code"),
  ];
  const first = bars.flatMap((bar) => (bar ? inside(bar).slice(0, 1) : []))[0];
  first?.focus();
  return !!first;
}

/** For a toolbar's keydown. */
export function toolbarKeys(editor: Editor, e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    editor.commands.focus();
    return;
  }
  if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || !(e.target instanceof HTMLButtonElement) || e.target.getAttribute("aria-expanded") === "true") return;
  const all = inside(e.currentTarget as Element);
  e.preventDefault();
  all[(all.indexOf(e.target) + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length]?.focus();
}
