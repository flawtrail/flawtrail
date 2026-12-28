import type { Content } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { initProseMirrorDoc } from "@tiptap/y-tiptap";
import type * as Y from "yjs";

/**
 * Edits a part of a shared document. The text is there from the start. On its own the
 * extension begins with an empty paragraph and then swaps the text in, with the cursor
 * still where that paragraph was: beside the text, when it begins with a list or a component.
 */
export function liveText(document: Y.Doc, field: string) {
  const fragment = document.getXmlFragment(field);
  const ySyncOptions: { mapping?: ReturnType<typeof initProseMirrorDoc>["mapping"] } = {};
  return Collaboration.extend({
    addOptions() {
      return { ...this.parent!(), fragment, ySyncOptions };
    },
    onBeforeCreate(event) {
      this.parent?.(event);
      const { doc, mapping } = initProseMirrorDoc(fragment, this.editor.schema);
      if (!doc.childCount) return;
      this.editor.options.content = doc as unknown as Content;
      ySyncOptions.mapping = mapping;
    },
  });
}
