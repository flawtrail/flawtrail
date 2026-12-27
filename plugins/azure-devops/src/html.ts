import type { Node } from "../../jira/src/markdown.ts";

// A finding's text as HTML, which is what Azure DevOps keeps long text in.
// Everything from the finding is escaped, so the only tags are the ones made
// here: nothing in it can load a picture, run, or mention somebody.

export const toHtml = (nodes: Node[]): string => nodes.map(block).join("");

const SIGNS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => SIGNS[c]!);

function block(n: Node): string {
  const content = n.content ?? [];
  switch (n.type) {
    case "heading":
      return `<h${n.attrs!.level}>${inline(content)}</h${n.attrs!.level}>`;
    case "codeBlock":
      return `<pre><code>${content.map((c) => escape(c.text!)).join("")}</code></pre>`;
    case "blockquote":
      return `<blockquote>${toHtml(content)}</blockquote>`;
    case "rule":
      return "<hr>";
    case "bulletList":
      return `<ul>${items(content)}</ul>`;
    case "orderedList":
      return `<ol start="${Number(n.attrs!.order)}">${items(content)}</ol>`;
    case "table":
      return `<table>${content.map((row) => `<tr>${row.content!.map(cell).join("")}</tr>`).join("")}</table>`;
    default:
      return `<p>${inline(content)}</p>`;
  }
}

/** Without a paragraph around the first line: that puts it below its bullet. */
const items = (list: Node[]) =>
  list
    .map(({ content = [] }) => {
      const [first, ...rest] = content;
      return `<li>${first?.type === "paragraph" ? inline(first.content!) + toHtml(rest) : toHtml(content)}</li>`;
    })
    .join("");

function cell(n: Node): string {
  const tag = n.type === "tableHeader" ? "th" : "td";
  return `<${tag}>${inline(n.content![0]!.content!)}</${tag}>`;
}

const TAGS: Record<string, string> = { strong: "strong", em: "em", strike: "s", code: "code" };

const inline = (nodes: Node[]): string =>
  nodes
    .map((n) => {
      if (n.type === "hardBreak") return "<br>";
      let out = escape(n.text!);
      for (const { type, attrs } of n.marks ?? []) out = type === "link" ? `<a href="${escape(attrs!.href)}">${out}</a>` : `<${TAGS[type]}>${out}</${TAGS[type]}>`;
      return out;
    })
    .join("");
