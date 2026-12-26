import type { Node as PmNode } from "@tiptap/pm/model";
import type { SpellingIssue } from "@flawtrail/core";

// What the spelling checker gets to read. Code, links, addresses, component
// output and technical names are blanked out before anything is sent. Every
// blanked character becomes one placeholder character, so a position in the
// text is still a position in the block. LanguageTool takes a run of these for
// some object in the sentence and keeps checking the grammar around it.

export const HIDDEN = "\uFFFC";
const hide = (s: string) => HIDDEN.repeat(s.length);

/** Blocks are sent together, as paragraphs. */
export const BLOCK_SEPARATOR = "\n\n";

const TECHNICAL: RegExp[] = [
  // A script or style with all of it, also when nobody closed it: <script>alert(1)
  /<(script|style)\b[^<>]*>[^]*?(?:<\/\1\s*>|$)/gi,
  // Markup: <script>, </div>
  /<\/?[a-z][^<>]*>/gi,
  // Calls and expressions: alert(1), document.write("x"), {{7*7}}, ${jndi:…}. Not the plural in "finding(s)".
  /(?<![\w$.])[\w$.]+\((?!e?s\))[^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)/g,
  /\$?\{[^{}\n]*\}|\{\{[^{}\n]*\}\}/g,
  // One thing set to another: onerror=alert, id=1042, and &lt;
  /(?<![\w-])[\w-]+=[^\s=]\S*[^\s.,;:!?)]/g,
  /&#?\w{2,8};/g,
  // Addresses with a scheme, without the punctuation that ends the sentence
  /(?<![\w+.-])[a-z][a-z\d+.-]*:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gi,
  // Email addresses
  /(?<![\w.%+-])[\w.%+-]+@[\w.-]*\w/g,
  // IPv4 with a port or prefix length, IPv6
  /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?:[:/]\d+)?/g,
  /(?<![\w:])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\w:])/gi,
  // Host and file names, with a port and path: api.example.com:8443/v2, web.config
  /(?<![\p{L}\p{N}_.-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{L}[\p{L}\p{N}_-]+(?::\d+)?(?:\/[^\s<>"']*[^\s<>"'.,;:!?)\]])?/gu,
  // Paths: /v2/readings?id=1, ~/.ssh/config, C:\Windows, \\server\share
  /(?<![\p{L}\p{N}_/])(?:~|\.{1,2})?\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gu,
  /(?<![\w\\])(?:[a-z]:\\|\\\\)[^\s<>"']+/gi,
];

const TOKEN = /[\p{L}\p{N}_-]+/gu;
/** A digit after a letter, an underscore or a capital inside: srv-db01, id_token, CVE-2026-1234, getUser. */
const IDENTIFIER = /\p{L}-?\d|_|\p{Ll}\p{Lu}/u;

/** A text block as the checker sees it: one character for every position inside the block. */
export function checkableText(block: PmNode): string {
  let text = "";
  block.forEach((node) => {
    if (node.isText) text += node.marks.some((m) => m.type.name === "code" || m.type.name === "link") ? hide(node.text!) : node.text!;
    else text += node.type.name === "hardBreak" ? "\n" : HIDDEN.repeat(node.nodeSize);
  });
  for (const re of TECHNICAL) text = text.replace(re, hide);
  return text.replace(TOKEN, (t) => (IDENTIFIER.test(t) ? hide(t) : t));
}

/** The document's text blocks except code, with the position where their content starts. */
export function textBlocks(doc: PmNode): { node: PmNode; start: number }[] {
  const blocks: { node: PmNode; start: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (!node.type.spec.code) blocks.push({ node, start: pos + 1 });
    return false;
  });
  return blocks;
}

/** Whether there are words to check: a block of only code or numbers has none. */
export const hasWords = (text: string) => /\p{L}{2}/u.test(text);

/**
 * Hands the issues found in several texts (sent as one, joined by
 * BLOCK_SEPARATOR) back to each text, with offsets in that text. Issues that
 * involve a placeholder or a line break are dropped: correcting one would
 * overwrite what the placeholder stands for.
 */
export function issuesPerText(texts: string[], issues: SpellingIssue[]): SpellingIssue[][] {
  let start = 0;
  return texts.map((text) => {
    const base = start;
    start += text.length + BLOCK_SEPARATOR.length;
    return issues
      .map((i) => ({ ...i, offset: i.offset - base }))
      .filter(({ offset, length, kind }) => {
        const end = offset + length;
        if (offset < 0 || end > text.length || length < 1) return false;
        if (/[\uFFFC\n]/.test(text.slice(offset, end))) return false;
        // The "s" of `token`s is no word of its own.
        return kind !== "spelling" || (text[offset - 1] !== HIDDEN && text[end] !== HIDDEN);
      });
  });
}
