import type { Element, ElementContent, Root } from "hast";
import { common, createLowlight } from "lowlight";

// One highlighter shared by the editor (CodeBlockLowlight) and the renderer,
// so code looks the same while typing and in print.
const base = createLowlight(common);

const span = (cls: string, value: string): Element => ({ type: "element", tagName: "span", properties: { className: [`hljs-${cls}`] }, children: [{ type: "text", value }] });
const plain = (value: string): ElementContent => ({ type: "text", value });

/** Whether the text starts like a raw HTTP request or response. */
export function looksLikeHttp(code: string): boolean {
  return /^(?:[A-Z]{3,10} \S+ HTTP\/\d(?:\.\d)?|HTTP\/\d(?:\.\d)? \d{3}\b)/.test(code.slice(0, 8000).trimStart());
}

/** The language of a message's body, from its Content-Type or else its first character. */
function bodyLanguage(head: string, body: string): string | null {
  const type = /^content-type:\s*([^;\s]+)/im.exec(head)?.[1]?.toLowerCase() ?? "";
  if (/json/.test(type)) return "json";
  if (/html|xml/.test(type)) return "xml";
  if (/javascript/.test(type)) return "javascript";
  if (/css/.test(type)) return "css";
  if (type) return null;
  return /^\s*[[{]/.test(body) ? "json" : /^\s*</.test(body) ? "xml" : null;
}

/** A raw request or response: start line, headers, and the body in its own language. */
function highlightHttp(raw: string): Root {
  const gap = /\r?\n\r?\n/.exec(raw);
  const head = gap ? raw.slice(0, gap.index) : raw;
  const out: Root["children"] = [];
  head.split("\n").forEach((line, i) => {
    if (i) out.push(plain("\n"));
    const request = i === 0 ? /^([A-Z]+)( +)(\S+)(.*)$/s.exec(line) : null;
    const status = i === 0 ? /^(HTTP\/[\d.]+)( +)(\d{3})(.*)$/s.exec(line) : null;
    const header = /^([\w-]+)(:)(.*)$/s.exec(line);
    if (status) out.push(span("meta", status[1]!), plain(status[2]!), span("number", status[3]!), plain(status[4]!));
    else if (request) out.push(span("keyword", request[1]!), plain(request[2]!), span("title", request[3]!), span("meta", request[4]!));
    else if (header) out.push(span("attr", header[1]!), span("punctuation", header[2]!), plain(header[3]!));
    else out.push(plain(line));
  });
  if (gap) {
    const body = raw.slice(gap.index + gap[0].length);
    const language = bodyLanguage(head, body);
    out.push(plain(gap[0]), ...(language ? base.highlight(language, body).children : [plain(body)]));
  }
  return { type: "root", children: out };
}

export const lowlight: typeof base = {
  ...base,
  highlight: (language, value, options) => (language === "http" ? highlightHttp(value) : base.highlight(language, value, options)),
  highlightAuto: (value, options) => (looksLikeHttp(value) ? highlightHttp(value) : base.highlightAuto(value, options)),
  listLanguages: () => [...base.listLanguages(), "http"],
  registered: (name) => name === "http" || base.registered(name),
};

export const CODE_LANGUAGES: { value: string; label: string }[] = [
  { value: "", label: "Plain text" },
  ...[
    ["bash", "Bash"],
    ["c", "C"],
    ["cpp", "C++"],
    ["csharp", "C#"],
    ["css", "CSS"],
    ["diff", "Diff"],
    ["go", "Go"],
    ["http", "HTTP"],
    ["java", "Java"],
    ["javascript", "JavaScript"],
    ["json", "JSON"],
    ["kotlin", "Kotlin"],
    ["markdown", "Markdown"],
    ["php", "PHP"],
    ["python", "Python"],
    ["ruby", "Ruby"],
    ["rust", "Rust"],
    ["sql", "SQL"],
    ["swift", "Swift"],
    ["typescript", "TypeScript"],
    ["xml", "HTML / XML"],
    ["yaml", "YAML"],
  ].map(([value, label]) => ({ value: value!, label: label! })),
];
