import type { AnyExtension, Extensions } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Highlight } from "@tiptap/extension-highlight";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { TextAlign } from "@tiptap/extension-text-align";
import { Typography } from "@tiptap/extension-typography";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { lowlight } from "@flawtrail/renderer/lowlight";
import { Figure } from "./figure";
import { Callout } from "./callout";
import { PageBreak } from "./page-break";
import { ComponentBlock, ComponentInline } from "./component";
import { Comment } from "./comment";

export { Figure, type FigureAttrs } from "./figure";
export { Callout, CALLOUT_TONES, type CalloutTone } from "./callout";
export { PageBreak } from "./page-break";
export { ComponentBlock, ComponentInline } from "./component";
export { Comment } from "./comment";

export interface SchemaOptions {
  /** Collaboration supplies its own history; the local one must be off. */
  history?: boolean;
  /**
   * Keep an empty paragraph after a closing list, table or code block so
   * there is somewhere to click (default on). Short fields turn it off:
   * opening one must never change it.
   */
  trailingNode?: boolean;
  /** Replace a node with a version that has a node view (client side). */
  override?: Partial<Record<"figure" | "callout" | "pageBreak" | "componentBlock" | "componentInline" | "codeBlock", AnyExtension>>;
}

/**
 * The document schema. The browser editor and the server (Yjs ⇄ JSON for
 * collaboration, validation) both build it from here, so a document that
 * opens in the editor always survives a round trip through the server.
 */
export function schemaExtensions(opts: SchemaOptions = {}): Extensions {
  const o = opts.override ?? {};
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      codeBlock: false,
      undoRedo: opts.history === false ? false : { depth: 200 },
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      dropcursor: { color: "var(--sk-accent, #1f5a6e)", width: 2 },
      trailingNode: opts.trailingNode === false ? false : { node: "paragraph" },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true, cellMinWidth: 48, lastColumnResizable: false } }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
    Typography.configure({ oneHalf: false, oneQuarter: false, threeQuarters: false, plusMinus: false, notEqual: false }),
    o.codeBlock ?? CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
    o.figure ?? Figure,
    o.callout ?? Callout,
    o.pageBreak ?? PageBreak,
    o.componentBlock ?? ComponentBlock,
    o.componentInline ?? ComponentInline,
    Comment,
  ];
}
