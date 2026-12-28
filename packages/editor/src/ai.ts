import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { markdownToBlocks } from "@flawtrail/core";

// The bridge between the editor and the writing assistant: the selection
// goes out as light markdown, the answer comes back as document content.
// What the assistant may write is in @flawtrail/core (markdown.ts).

function inlineMarkdown(node: PMNode): string {
  let out = "";
  node.forEach((child) => {
    if (child.isText) {
      let t = child.text ?? "";
      const marks = child.marks.map((m) => m.type.name);
      if (marks.includes("bold") && t.trim()) t = `**${t}**`;
      if (marks.includes("italic") && t.trim()) t = `*${t}*`;
      out += t;
    } else if (child.type.name === "hardBreak") out += "\n";
    else if (child.type.name === "componentInline") out += `[${String(child.attrs.name ?? "")}]`;
  });
  return out;
}

function blockMarkdown(node: PMNode, depth = 0): string[] {
  const pad = "  ".repeat(depth);
  switch (node.type.name) {
    case "paragraph":
    case "heading":
      return [inlineMarkdown(node)];
    case "bulletList":
    case "taskList": {
      const lines: string[] = [];
      node.forEach((item) => {
        const [first, ...rest] = blocksOf(item, depth + 1);
        lines.push(`${pad}- ${first ?? ""}`, ...rest);
      });
      return [lines.join("\n")];
    }
    case "orderedList": {
      const lines: string[] = [];
      let n = Number(node.attrs.start ?? 1);
      node.forEach((item) => {
        const [first, ...rest] = blocksOf(item, depth + 1);
        lines.push(`${pad}${n++}. ${first ?? ""}`, ...rest);
      });
      return [lines.join("\n")];
    }
    case "blockquote":
    case "callout":
      return blocksOf(node, depth);
    default:
      return node.textContent ? [node.textContent] : [];
  }
}

function blocksOf(node: PMNode, depth: number): string[] {
  const out: string[] = [];
  node.forEach((c) => out.push(...blockMarkdown(c, depth)));
  return out;
}

/** The current selection as light markdown, plus its range. */
export function selectionMarkdown(editor: Editor): { from: number; to: number; text: string } {
  const { from, to } = editor.state.selection;
  const slice = editor.state.doc.slice(from, to);
  const parts: string[] = [];
  let inline = "";
  slice.content.forEach((n) => {
    if (n.isInline) inline += n.isText ? (n.text ?? "") : "";
    else parts.push(...blockMarkdown(n));
  });
  if (inline) parts.unshift(inline);
  return { from, to, text: parts.join("\n\n").trim() };
}

/** Plain text before and after the range, for context (never rewritten). */
export function surroundingText(editor: Editor, from: number, to: number, chars = 3000): string {
  const doc = editor.state.doc;
  const before = doc.textBetween(Math.max(0, from - chars * 2), from, "\n\n").slice(-chars);
  const after = doc.textBetween(to, Math.min(doc.content.size, to + chars * 2), "\n\n").slice(0, chars);
  return `${before}\n[…the passage…]\n${after}`.trim();
}

/** Whether the range sits inside a single textblock (replace inline, keep the block). */
export function isInlineRange(editor: Editor, from: number, to: number): boolean {
  const $from = editor.state.doc.resolve(from);
  const $to = editor.state.doc.resolve(to);
  return $from.sameParent($to) && $from.parent.isTextblock;
}

/** Replace the range with the assistant's answer, as one undoable step. */
export function applyAiText(editor: Editor, from: number, to: number, md: string): void {
  const blocks = markdownToBlocks(md);
  if (!blocks.length) return;
  const chain = editor.chain().focus();
  if (isInlineRange(editor, from, to) && blocks.length === 1 && blocks[0]!.type === "paragraph") {
    chain.insertContentAt({ from, to }, blocks[0]!.content ?? []).run();
  } else {
    chain.insertContentAt({ from, to }, blocks).run();
  }
}

const TEXT = new Set(["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "callout"]);
/** The blocks somebody wrote. Not components, tables, figures and code, or a list with one of them in it. */
function writtenBlocks(doc: PMNode): { node: PMNode; from: number; to: number }[] {
  const out: { node: PMNode; from: number; to: number }[] = [];
  doc.forEach((node, from) => {
    let text = TEXT.has(node.type.name);
    node.descendants((n) => void (text &&= n.isInline || TEXT.has(n.type.name) || n.type.name === "listItem" || n.type.name === "taskItem"));
    if (text) out.push({ node, from, to: from + node.nodeSize });
  });
  return out;
}

/** What is written in the whole document, as light markdown. */
export const writtenText = (editor: Editor): string => writtenBlocks(editor.state.doc).flatMap((b) => blockMarkdown(b.node)).filter((t) => t.trim()).join("\n\n");

/** Put the answer where that text was, as one undoable step. Everything else in the document stays. */
export function replaceWrittenText(editor: Editor, md: string): void {
  const blocks = markdownToBlocks(md);
  if (!blocks.length) return;
  const { tr, doc, schema } = editor.state;
  const [first, ...rest] = writtenBlocks(doc);
  for (const b of rest.reverse()) tr.delete(b.from, b.to);
  const at = first?.from ?? 0;
  tr.replaceWith(at, first?.to ?? 0, blocks.map((b) => schema.nodeFromJSON(b)));
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1))).scrollIntoView();
  editor.view.dispatch(tr);
  editor.view.focus();
}

/** Insert the answer as new blocks after the selection's last block. */
export function insertAiTextAfter(editor: Editor, to: number, md: string): void {
  const blocks = markdownToBlocks(md);
  if (!blocks.length) return;
  const $to = editor.state.doc.resolve(to);
  const pos = $to.depth > 0 ? $to.after(1) : to;
  editor.chain().focus().insertContentAt(pos, blocks).run();
}
