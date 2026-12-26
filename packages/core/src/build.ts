import type { DocNode } from "./document";

// Small builders for document JSON (seed data, samples, tests). The output is
// exactly what the editor schema produces.

type Inline = string | DocNode;
type Mark = "bold" | "italic" | "underline" | "strike" | "code" | "highlight" | "subscript" | "superscript";

export function text(t: string, ...marks: Mark[]): DocNode {
  return marks.length ? { type: "text", text: t, marks: marks.map((m) => ({ type: m })) } : { type: "text", text: t };
}
export const b = (t: string) => text(t, "bold");
export const i = (t: string) => text(t, "italic");
export const link = (t: string, href: string): DocNode => ({ type: "text", text: t, marks: [{ type: "link", attrs: { href } }] });

function inl(c: Inline[]): DocNode[] {
  return c.filter((x) => x !== "").map((x) => (typeof x === "string" ? text(x) : x));
}

export function p(...c: Inline[]): DocNode {
  const content = inl(c);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
}
export function h(level: 1 | 2 | 3 | 4, t: string): DocNode {
  return { type: "heading", attrs: { level }, content: [text(t)] };
}
const item = (x: Inline | DocNode[]): DocNode => ({
  type: "listItem",
  content: Array.isArray(x) ? x : [p(x)],
});
export function ul(...items: (Inline | DocNode[])[]): DocNode {
  return { type: "bulletList", content: items.map(item) };
}
export function ol(...items: (Inline | DocNode[])[]): DocNode {
  return { type: "orderedList", attrs: { start: 1 }, content: items.map(item) };
}
export function tasks(...items: [boolean, string][]): DocNode {
  return { type: "taskList", content: items.map(([checked, t]) => ({ type: "taskItem", attrs: { checked }, content: [p(t)] })) };
}
export function table(rows: Inline[][], header = true): DocNode {
  return {
    type: "table",
    content: rows.map((r, ri) => ({
      type: "tableRow",
      content: r.map((cell) => ({ type: header && ri === 0 ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(cell)] })),
    })),
  };
}
export function callout(tone: "info" | "success" | "warning" | "danger" | "note", ...blocks: (DocNode | string)[]): DocNode {
  return { type: "callout", attrs: { tone }, content: blocks.map((x) => (typeof x === "string" ? p(x) : x)) };
}
export function quote(...blocks: (DocNode | string)[]): DocNode {
  return { type: "blockquote", content: blocks.map((x) => (typeof x === "string" ? p(x) : x)) };
}
export function code(language: string, source: string): DocNode {
  return { type: "codeBlock", attrs: { language }, content: [text(source)] };
}
export function figure(attrs: { assetId?: string; src?: string; caption?: string; alt?: string; width?: number; align?: "left" | "center" | "right" }): DocNode {
  return { type: "figure", attrs: { assetId: null, src: null, caption: "", alt: "", width: 100, align: "center", ...attrs } };
}
export function cmp(name: string, props: Record<string, unknown> = {}): DocNode {
  return { type: "componentBlock", attrs: { name, props } };
}
export function icmp(name: string, props: Record<string, unknown> = {}): DocNode {
  return { type: "componentInline", attrs: { name, props } };
}
export const hr = (): DocNode => ({ type: "horizontalRule" });
export const pageBreak = (): DocNode => ({ type: "pageBreak" });
export function doc(...blocks: DocNode[]): DocNode {
  return { type: "doc", content: blocks };
}
