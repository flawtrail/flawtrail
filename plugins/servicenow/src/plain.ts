import type { Node } from "../../jira/src/markdown.ts";

// A finding's text as plain text: ServiceNow shows descriptions and work notes
// as they are. With one exception, which plain() at the end takes care of.

export const toText = (nodes: Node[]): string => plain(blocks(nodes));

const blocks = (nodes: Node[]): string => nodes.map(block).join("\n\n");

function block(n: Node): string {
  const content = n.content ?? [];
  switch (n.type) {
    case "codeBlock":
      return content.map((c) => c.text!).join("");
    case "blockquote":
      return behind("> ", "> ", blocks(content));
    case "rule":
      return "----";
    case "bulletList":
      return content.map((item) => behind("- ", "  ", inItem(item))).join("\n");
    case "orderedList": {
      const from = Number(n.attrs!.order);
      return content.map((item, i) => behind(`${from + i}. `, "   ", inItem(item))).join("\n");
    }
    case "table":
      return content.map((row) => row.content!.map((cell) => inline(cell.content![0]!.content!).replaceAll("\n", " ")).join(" | ")).join("\n");
    default:
      return inline(content);
  }
}

const inItem = (item: Node) => item.content!.map(block).join("\n");
const behind = (first: string, others: string, text: string) => first + text.replaceAll("\n", `\n${others}`);

const inline = (nodes: Node[]): string =>
  nodes
    .map((n) => {
      if (n.type === "hardBreak") return "\n";
      const code = n.marks?.some((m) => m.type === "code");
      const shown = code ? `\`${n.text}\`` : n.text!;
      const to = n.marks?.find((m) => m.type === "link")?.attrs!.href;
      return to && to !== n.text ? `${shown} (${to})` : shown;
    })
    .join("");

/** ServiceNow shows what is between [code] and [/code] as HTML, so text from a finding mustn't have that. */
export const plain = (text: string) => text.replace(/\[(?=[\s/]*code)/gi, "[ ");
