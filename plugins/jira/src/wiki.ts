import type { Node } from "./markdown.ts";

// The same content as wiki markup, for Jira Data Center. Text is escaped, so a
// finding can't bring in a picture from elsewhere ("!https://…!"), a macro or
// a mention.
//
// https://jira.atlassian.com/secure/WikiRendererHelpAction.jspa?section=all

export const toWiki = (nodes: Node[]): string => nodes.map((n) => block(n, "")).join("\n\n");

/** `list`: the bullets in front of an item, "*#" for a numbered list in a bulleted one. */
function block(n: Node, list: string): string {
  const content = n.content ?? [];
  switch (n.type) {
    case "heading":
      return `h${n.attrs!.level}. ${inline(content)}`;
    case "codeBlock":
      return `{noformat}\n${content.map((c) => c.text).join("").replace(/\{(?=noformat)/gi, "{ ")}\n{noformat}`;
    case "blockquote":
      return `{quote}\n${toWiki(content)}\n{quote}`;
    case "rule":
      return "----";
    case "bulletList":
    case "orderedList": {
      const mark = list + (n.type === "bulletList" ? "*" : "#");
      return content.map((item) => `${mark} ${item.content!.map((c) => block(c, mark)).join("\n")}`).join("\n");
    }
    case "table":
      return content
        .map((row) => {
          const line = row.content![0]!.type === "tableHeader" ? "||" : "|";
          return line + row.content!.map((cell) => `${inline(cell.content![0]!.content!).replaceAll("\n", " ") || " "}${line}`).join("");
        })
        .join("\n");
    default:
      return inline(content).replace(/^#/gm, "&#35;");
  }
}

const SIGNS: Record<string, string> = { strong: "*", em: "_", strike: "-" };

function inline(nodes: Node[]): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "\n";
      const all = n.text!;
      const inner = all.trim();
      if (!inner) return all;
      let out = escape(inner);
      for (const { type, attrs } of n.marks ?? []) {
        if (type === "code") out = `{{${out}}}`;
        else if (type === "link") out = `[${out}|${attrs!.href.replace(/[|[\]{}\\^\s]/g, encodeURIComponent)}]`;
        else out = SIGNS[type] + out + SIGNS[type];
      }
      // "* bold *" isn't bold: the spaces go outside.
      const from = all.indexOf(inner);
      return all.slice(0, from) + out + all.slice(from + inner.length);
    })
    .join("");
}

/**
 * A backslash in front of what would start formatting. Signs inside a word
 * ("user_id", "cross-site") don't, and stay readable without one. "\\" would be
 * a line break, so a backslash itself becomes an entity.
 */
const escape = (s: string) =>
  s.replace(/[\\{}[\]|!]|(?<!\w)[*_+^~?-]|[*_+^~?-](?!\w)|&(?=#?\w{1,10};)/g, (c) => (c === "\\" ? "&#92;" : c === "&" ? "&amp;" : `\\${c}`));
