import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";

// Section numbers in the editor's left margin (1, 1.2, 1.2.3), computed the
// same way the renderer numbers headings for print. Top-level headings only.

export interface HeadingNumbersOptions {
  enabled: boolean;
}

const key = new PluginKey<DecorationSet>("headingNumbers");

function build(doc: PmNode, enabled: boolean): DecorationSet {
  const decos: Decoration[] = [];
  const counters = [0, 0, 0, 0];
  doc.forEach((node, offset) => {
    if (node.type.name !== "heading") return;
    const level = Math.min(Math.max(Number(node.attrs.level ?? 1), 1), 4);
    counters[level - 1]!++;
    for (let i = level; i < 4; i++) counters[i] = 0;
    const id = `h-${offset}`;
    const attrs: Record<string, string> = { "data-anchor": id };
    if (enabled && level <= 3) attrs["data-num"] = counters.slice(0, level).map((n) => Math.max(n, 1)).join(".");
    decos.push(Decoration.node(offset, offset + node.nodeSize, attrs));
  });
  return DecorationSet.create(doc, decos);
}

export const HeadingNumbers = Extension.create<HeadingNumbersOptions>({
  name: "headingNumbers",

  addOptions() {
    return { enabled: true };
  },

  addProseMirrorPlugins() {
    const ext = this;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => build(state.doc, ext.options.enabled),
          apply: (tr, old, _o, state) => (tr.docChanged || tr.getMeta(key) ? build(state.doc, ext.options.enabled) : old),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});

/** Turn the margin numbers on or off (follows the theme's numbered-headings setting). */
export function setHeadingNumbers(editor: { extensionManager: { extensions: { name: string; options: unknown }[] }; view: { dispatch: (tr: unknown) => void; state: { tr: { setMeta: (k: unknown, v: unknown) => unknown } } } }, enabled: boolean): void {
  const ext = editor.extensionManager.extensions.find((e) => e.name === "headingNumbers");
  if (!ext) return;
  (ext.options as HeadingNumbersOptions).enabled = enabled;
  editor.view.dispatch(editor.view.state.tr.setMeta(key, true));
}
