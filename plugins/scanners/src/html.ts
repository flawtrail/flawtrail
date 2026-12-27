import { webLinks } from "./issues.ts";

// Some scanners write their texts in HTML. Only its formatting is taken out:
// "Close the <form>" keeps its tag, because there the tag is what it is about.

const BLOCK = /<\/?(?:p|div|h[1-6]|ul|ol|dl|dt|dd|table|thead|tbody|tr|blockquote|center|hr)(?:\s[^<>]*)?\/?>/gi;
const INLINE = /<\/?(?:a|b|i|u|em|strong|small|big|tt|code|span|font|sup|sub|td|th|img|li|pre|label|nobr|wbr)(?:\s[^<>]*)?\/?>/gi;
const NAMED: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&", hellip: "…", ndash: "–", mdash: "—", bull: "•", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™" };

function decode(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,6}));/gi, (whole, hex?: string, dec?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

/** Paragraphs and lists as people write them: one empty line at most, and none in a list. */
export const tidy = (text: string): string =>
  text
    .replace(/[ \t\u00a0]+$/gm, "")
    .replace(/^ (?=\S)/gm, "")
    .replace(/^- *\n+(?=\S)/gm, "- ")
    .replace(/\n{2,}(?=- )/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** HTML as plain text, with its paragraphs and lists. Text without HTML stays as it is. */
export function htmlText(html: string): string {
  const source = html.replace(/\r\n?/g, "\n");
  // Where tags make the lines, a line break in the source is only a space. Not in <pre>.
  const lines = /<(?:p|br|div|li|tr|h[1-6])\b/i.test(source) ? source.split(/(<pre\b[^<>]*>[\s\S]*?<\/pre>)/i).map((part, i) => (i % 2 ? `\n${part}\n` : part.replace(/\s+/g, " "))).join("") : source;
  const text = lines
    .replace(/ ?<br\s*\/?> ?/gi, "\n")
    .replace(/<li(?:\s[^<>]*)?>/gi, "\n- ")
    .replace(/<\/t[dh]>/gi, "  ")
    .replace(BLOCK, "\n\n")
    .replace(INLINE, "");
  return tidy(decode(text));
}

/** The addresses that a text in HTML links to, or has as plain text. */
export const htmlLinks = (html: string): string[] => webLinks([...html.matchAll(/https?:\/\/[^\s<>"']{4,2000}/gi)].map(([url]) => decode(url).replace(/[.,;:)\]]+$/, "")));
