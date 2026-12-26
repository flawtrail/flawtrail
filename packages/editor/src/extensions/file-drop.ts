import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { UploadedImage } from "../context";

// Dropping or pasting image files inserts figures. Each file is uploaded
// first, perhaps after something in it was blacked out; the figure appears
// where it was dropped once that is done.

export interface FileDropOptions {
  upload: ((file: File) => Promise<UploadedImage | null>) | null;
  onError: (message: string) => void;
}

const IMAGE = /^image\/(png|jpe?g|gif|webp|svg\+xml)$/;

async function insertFiles(view: EditorView, files: File[], pos: number, opts: FileDropOptions) {
  for (const file of files) {
    if (!IMAGE.test(file.type)) continue;
    try {
      const img = await opts.upload!(file);
      if (!img) continue;
      if (view.isDestroyed) return;
      const node = view.state.schema.nodes.figure!.create({ assetId: img.assetId, alt: file.name.replace(/\.[^.]+$/, ""), width: 100, align: "center" });
      // Others may have typed in the meantime. Between blocks, never inside a paragraph.
      const $pos = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size));
      const at = $pos.depth > 0 ? $pos.after(1) : $pos.pos;
      view.dispatch(view.state.tr.insert(at, node));
      pos = at + node.nodeSize;
    } catch (e) {
      opts.onError(e instanceof Error ? e.message : "Upload failed");
    }
  }
}

export const FileDrop = Extension.create<FileDropOptions>({
  name: "fileDrop",

  addOptions() {
    return { upload: null, onError: () => {} };
  },

  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin({
        key: new PluginKey("fileDrop"),
        props: {
          handleDrop(view, event, _slice, moved) {
            if (moved || !opts.upload || !view.editable) return false;
            const files = [...(event.dataTransfer?.files ?? [])].filter((f) => IMAGE.test(f.type));
            if (!files.length) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            const $pos = view.state.doc.resolve(at?.pos ?? view.state.selection.from);
            // Insert between blocks, never inside a paragraph.
            const pos = $pos.depth > 0 ? $pos.after(1) : $pos.pos;
            void insertFiles(view, files, pos, opts);
            return true;
          },
          handlePaste(view, event) {
            if (!opts.upload || !view.editable) return false;
            const files = [...(event.clipboardData?.files ?? [])].filter((f) => IMAGE.test(f.type));
            if (!files.length) return false;
            event.preventDefault();
            const $from = view.state.selection.$from;
            const pos = $from.depth > 0 ? $from.after(1) : $from.pos;
            void insertFiles(view, files, pos, opts);
            return true;
          },
        },
      }),
    ];
  },
});
