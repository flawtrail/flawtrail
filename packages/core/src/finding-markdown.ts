import type { DocNode } from "./document";
import { readProof } from "./ai-finding";
import { blankEvidence, composeFinding, cutText, figure, headingsFrom, severityIn, severityWord, tooLong, words, type FileEvidence, type FileFinding } from "./finding-file";
import { docToMarkdown, markdownToBlocks } from "./markdown";
import { NARRATIVE_FIELDS, type NarrativeField } from "./security/finding";
import type { Severity } from "./security/severity";
import { shortSpaces, trimEndOf } from "./trim";

// Findings as Markdown files, both ways. People write them elsewhere (in an
// editor, in Obsidian, in a Flawtrail that can't reach this one) and bring them
// in later. The reader takes what people really write: properties on top or in
// the text, sections under the names they use, one finding in a file or many.
// What it can't place stays in the text, and what it has to leave out it says.
// The format is described in docs/MARKDOWN-FINDINGS.md.

export interface FindingFile {
  findings: FileFinding[];
  /** There is text that belongs to no finding, such as an introduction. */
  leftover: boolean;
}

// ---------------------------------------------------------------------------
// The names people use

export type Section = NarrativeField | "evidence" | "internal" | "affected" | "references" | "severity" | "cvss" | "cwe" | "owasp" | "tags" | "system" | "title";

const NAMES: Record<Section, string> = {
  description: "description|summary|overview|details|technical details|vulnerability details|vulnerability description|background|observation|observations|tldr|beskrivelse|sammendrag|oppsummering|detaljer|tekniske detaljer|observasjon|bakgrunn",
  impact: "impact|business impact|security impact|consequence|consequences|risk|konsekvens|konsekvenser|påvirkning|risiko",
  steps: "steps to reproduce|steps|step by step|reproduction|reproduction steps|how to reproduce|to reproduce|reproduce|proof of concept|poc|exploitation|exploit|attack scenario|fremgangsmåte|steg|steg for å gjenskape|slik gjenskapes det|gjenskape|reproduksjon",
  recommendation: "recommendation|recommendations|remediation|remediation steps|mitigation|mitigations|fix|suggested fix|how to fix|solution|anbefaling|anbefalinger|anbefalt tiltak|tiltak|utbedring|løsning",
  evidence: "evidence|screenshots|screenshot|attachments|proof|bevis|skjermbilder|skjermbilde|vedlegg",
  internal: "internal evidence|intern dokumentasjon",
  affected: "affected|affected assets|affected asset|affected systems|affected hosts|affected host|affected urls|affected url|affected endpoints|affected endpoint|affected components|affected component|affected targets|affected resources|assets|targets|target|hosts|host|endpoints|endpoint|url|urls|location|locations|berørt|berørte systemer|berørte endepunkter|berørte mål|mål",
  references: "references|reference|links|further reading|resources|referanser|referanse|kilder|lenker",
  severity: "severity|risk rating|risk level|severity rating|alvorlighet|alvorlighetsgrad",
  cvss: "cvss|cvss vector|cvss score|cvss v3|cvss v3.1|cvss v4|cvss v4.0|cvss 3.1|cvss 4.0|cvss string|cvss-vektor|vector",
  cwe: "cwe|cwe id|cwe-id|weakness|svakhet",
  owasp: "owasp|owasp category|owasp top 10|owasp-kategori",
  tags: "tags|tag|labels|keywords|stikkord|etiketter",
  system: "system|application|app|applikasjon",
  title: "title|name|tittel|navn",
};
const SECTIONS = new Map((Object.entries(NAMES) as [Section, string][]).flatMap(([section, names]) => names.split("|").map((n) => [n, section] as const)));
/** Properties that a copy from Flawtrail or a notebook has, and that mean nothing here. */
const IGNORED = new Set(["ref", "id", "status", "state", "engagement", "ticket", "released", "due", "updated", "created", "date", "author", "aliases", "cssclasses", "dato", "forfatter"]);
/** Sections that are text. The others are facts. */
const TEXTS = new Set<Section>(["description", "impact", "steps", "recommendation", "evidence", "internal"]);
/** A heading over a list of findings. */
const CONTAINER = /^(?:the |detailed |technical |list of )?(?:findings|vulnerabilities|issues|results|funn|sårbarheter|resultater)$/;
/** Sections that make what is above them a finding. */
const STRONG = new Set<Section | undefined>(["description", "impact", "steps", "recommendation", "severity", "cvss"]);
/** Reports have these too, above their findings. */
const WEAK = /^(?:summary|overview|background|risk|sammendrag|oppsummering|bakgrunn|risiko)$/;

/** "2.1 **Steps to Reproduce:**" → "steps to reproduce" */
export const nameOf = (heading: string) => trimEndOf(words(heading).toLowerCase().replace(/^(?:\d+(?:\.\d+)*[.)]?\s+)?[^\p{L}]*/u, "").replace(/_/g, " "), " :");
export const sectionOf = (heading: string) => SECTIONS.get(nameOf(heading));

// ---------------------------------------------------------------------------
// The outline of a file

interface Part {
  level: number;
  /** Only the list under a name in bold: "**Affected:**". What comes after it is text again. */
  list?: boolean;
  heading: string;
  /** The heading as it was written, for when the part stays in the text. */
  raw: string;
  /** What followed on the same line: "**Impact:** They can read everything." */
  rest: string;
  lines: string[];
  parts: Part[];
}

const FENCE = /^\s*(`{3,}|~{3,})([^`]*)$/;
const ITEM = /^\s*(?:[-*+•]|\d{1,4}[.)])\s+/;

/** "**Impact**", "**Impact:** text" and, after an empty line, "Impact:" alone on a line. */
function labelIn(line: string, alone: boolean): { name: string; rest: string } | null {
  const bold = /^(?:\*\*|__)([^*_:\n]{2,40})(:?)\s*(?:\*\*|__)\s*(:?)\s*(.*)$/.exec(line);
  // "**Fix** the setting" is a sentence.
  if (bold) return bold[2] || bold[3] || !bold[4] ? { name: bold[1]!, rest: bold[4]! } : null;
  const plain = alone ? /^([\p{L} ]{2,40}):$/u.exec(line) : null;
  return plain && { name: plain[1]!, rest: "" };
}

/** "Title ##" is "Title": signs at the end only close the heading. */
function headingText(rest: string): string {
  const text = trimEndOf(rest, " \t");
  const before = trimEndOf(text, "#");
  return before !== text && " \t".includes(before.at(-1) ?? "#") ? trimEndOf(before, " \t") : text;
}

/** Calls `line` for every line, with whether it is inside a block of code (its fences included). */
function eachLine(lines: string[], line: (text: string, inCode: boolean, i: number) => void) {
  let fence = "";
  lines.forEach((text, i) => {
    const mark = FENCE.exec(text)?.[1] ?? "";
    const inside = !!fence;
    if (!fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && !FENCE.exec(text)![2]!.trim()) fence = "";
    line(text, inside || !!mark, i);
  });
}

function outline(text: string): Part {
  const root: Part = { level: 0, heading: "", raw: "", rest: "", lines: [], parts: [] };
  const open = [root];
  /** The level of the last real heading: names in bold go one below it. */
  let above = 0;
  const start = (level: number, heading: string, raw: string, rest = "", list = false) => {
    while (open.at(-1)!.level >= level) open.pop();
    const part: Part = { level, list, heading, raw, rest, lines: [], parts: [] };
    open.at(-1)!.parts.push(part);
    open.push(part);
  };
  const lines = text.split("\n");
  let skip = -1;
  eachLine(lines, (line, inCode, i) => {
    if (i === skip) return;
    if (!inCode) {
      const heading = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
      const title = heading && headingText(heading[2]!);
      if (title) {
        above = heading[1]!.length;
        return start(above, title, line);
      }
      const alone = !lines[i - 1]?.trim();
      // A line with === or --- under it.
      const under = alone && line.trim() && !/^\s*(?:[-*+>|]|\d+[.)])/.test(line) ? /^ {0,3}(=+|-{2,})\s*$/.exec(lines[i + 1] ?? "")?.[1] : undefined;
      if (under) {
        skip = i + 1;
        above = under[0] === "=" ? 1 : 2;
        return start(above, line.trim(), `${"#".repeat(above)} ${line.trim()}`);
      }
      const label = labelIn(line.trim(), alone);
      const section = label ? sectionOf(label.name) : undefined;
      if (section && TEXTS.has(section)) return start(above + 1, label!.name, line, label!.rest);
      // Of facts, only a list that follows; "**Severity:** High" is read with the properties.
      if (label && (section === "affected" || section === "references") && !label.rest) return start(above + 1, label.name, line, "", true);
      if (open.at(-1)!.list && alone && line.trim() && !ITEM.test(line) && open.at(-1)!.lines.some((l) => l.trim())) open.pop();
    }
    open.at(-1)!.lines.push(line);
  });
  return root;
}

/** A part as the Markdown it was, without its heading. */
const contentOf = (p: Part): string => [p.rest, ...p.lines, ...p.parts.map((x) => [x.raw, contentOf({ ...x, rest: "" })].join("\n"))].join("\n").trim();

/** The parts of a file that are findings, wherever in its outline they are. */
function findingsIn(part: Part): Part[] {
  const own = part.parts.map((p) => sectionOf(p.heading));
  const strong = new Set(own.filter((s, i) => STRONG.has(s) && !WEAK.test(nameOf(part.parts[i]!.heading)))).size;
  if (strong >= 2) return [part];
  const others = part.parts.filter((_, i) => !own[i]);
  const below = others.map(findingsIn);
  if (part.level && CONTAINER.test(nameOf(part.heading)) && others.length) return others.flatMap((p, i) => (below[i]!.length ? below[i]! : [p]));
  const found = below.flat();
  if (found.length > (strong ? 1 : 0)) return found;
  return strong || own.some(Boolean) || properties(part.lines).values.has("severity") ? [part] : [];
}

// ---------------------------------------------------------------------------
// Properties

type Values = Map<Section, string[]>;
const add = (values: Values, section: Section, list: string[]) => values.set(section, [...(values.get(section) ?? []), ...list.filter((v) => v.trim())]);
// A value without the signs around it. What is inside stays: "/api/*/users/*" isn't italic.
export const plainValue = (s: string) =>
  s
    .trim()
    .replace(/^(?:\*\*(.+)\*\*|`+([^`]+)`+|<([^<>]+)>)$/, (_, bold?: string, code?: string, link?: string) => (bold ?? code ?? link)!)
    .replace(/^\[([^[\]]*)\]\(<?(.+?)>?\)$/, (_, shown: string, to: string) => (/^https?:/i.test(to) ? to : shown))
    .replace(/\\([\\`*_[\]<>#+\-.)|~])/g, "$1")
    .trim();

/** Lines such as "**Severity:** High · **CVSS:** 8.1", "- CWE: 639" and small tables of them, and the lines that are none. */
function properties(lines: string[]): { values: Values; rest: string[] } {
  const values: Values = new Map();
  const known = (key: string) => IGNORED.has(nameOf(key)) || SECTIONS.has(nameOf(key));
  const read = (key: string, value: string): boolean => {
    const name = nameOf(key);
    if (IGNORED.has(name)) return true;
    let section = SECTIONS.get(name);
    // "Risk: High" is a severity, a longer text is what is at stake.
    if (name === "risk" || name === "risiko") section = severityIn(value) && value.length < 30 ? "severity" : undefined;
    if (!section || TEXTS.has(section) || !value.trim()) return false;
    add(values, section, section === "affected" || section === "tags" || section === "references" ? value.split(/,\s+|<br\s*\/?>/i).map(plainValue) : [value]);
    return true;
  };
  const readTable = (rows: string[][]): boolean => {
    const rule = rows[1]?.every((c) => /^:?-+:?$/.test(c));
    const [head, ...body] = rule ? [rows[0]!, ...rows.slice(2)] : [null, ...rows];
    // One row under its names, or a name and a value in every row.
    if (head?.every(known) && body.length === 1 && !known(body[0]![0] ?? "")) return head.map((name, i) => read(name, body[0]![i] ?? "")).every(Boolean);
    if (rows.some((r) => r.length !== 2)) return false;
    if (head && known(head[0]!)) read(head[0]!, head[1]!);
    return body.map((r) => read(r[0]!, r[1]!)).every(Boolean);
  };

  const rest: string[] = [];
  let table: string[] = [];
  const endTable = () => {
    if (table.length && !readTable(table.map((l) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim())))) rest.push(...table);
    table = [];
  };
  eachLine(lines, (line, inCode) => {
    const text = line.trim();
    if (!inCode && text.startsWith("|")) return void table.push(line);
    endTable();
    const pairs = inCode || !text ? [] : text.split(/\s+[·|•]\s+/).map((s) => /^(?:[-*+]\s+)?(?:\*\*|__)?([\p{L}][\p{L}\d ._-]{0,30}?)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.+)$/u.exec(s));
    if (!pairs.length || !pairs.every((p) => p && known(p[1]!)) || !pairs.map((p) => read(p![1]!, p![2]!)).every(Boolean)) rest.push(line);
  });
  endTable();
  return { values, rest };
}

/**
 * The properties at the top of a file, in the YAML people write there: text,
 * lists and quotes. No anchors, types or nesting.
 */
function frontMatter(text: string): { values: Values; body: string } {
  const values: Values = new Map();
  const end = /^---[ \t]*\n/.test(text) ? /\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text) : null;
  if (!end) return { values, body: text };
  const scalar = (raw: string): string => {
    const v = raw.trim();
    if (/^".*"$/.test(v)) {
      try {
        return String(JSON.parse(v));
      } catch {
        return v.slice(1, -1);
      }
    }
    return /^'.*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v.replace(/\s+#.*$/, "");
  };
  const lines = text.slice(0, end.index).split("\n").slice(1).map(shortSpaces);
  const raw = new Map<string, string[]>();
  for (let i = 0; i < lines.length; i++) {
    const m = /^([\p{L}_][\p{L}\d ._-]*?)[ \t]*:(?:[ \t]+(.*)|)$/u.exec(lines[i]!);
    if (!m) continue;
    const value = (m[2] ?? "").trim();
    const more: string[] = [];
    while (/^(?:\s+\S|- )/.test(lines[i + 1] ?? "")) more.push(lines[++i]!);
    const list = /^\[(.*)\]$/.exec(value);
    if (list) raw.set(m[1]!, (list[1]!.match(/"(?:[^"\\]|\\.)*"|'[^']*'|[^,\s][^,]*/g) ?? []).map(scalar));
    else if (/^[|>][+-]?$/.test(value)) raw.set(m[1]!, [more.map((l) => l.trim()).join("\n")]);
    else if (value) raw.set(m[1]!, [scalar([value, ...more.map((l) => l.trim())].join(" "))]);
    else raw.set(m[1]!, more.flatMap((l) => /^\s*-\s+(.*)$/.exec(l)?.slice(1) ?? []).map(scalar));
  }
  // A line across the page, not properties.
  if (!raw.size) return { values, body: text };
  const names = new Set([...raw.keys()].map(nameOf));
  for (const [key, list] of raw) {
    const name = nameOf(key);
    // The address of the finding in the Flawtrail it came from.
    if (IGNORED.has(name) || (name === "url" && (names.has("affected") || names.has("ref")))) continue;
    const section = name === "risk" || name === "risiko" ? "severity" : SECTIONS.get(name);
    if (section) add(values, section, list);
  }
  return { values, body: text.slice(end.index + end[0].length) };
}

// ---------------------------------------------------------------------------
// Pictures

/** "400" and "400x300" are sizes, and these names say nothing about the picture. */
const NO_CAPTION = /^(?:\d+(?:x\d+)?|untitled(?: \d+)?|image\d*|img|alt text|screenshot|bilde|pasted image \d+|.*\.(?:png|jpe?g|gif|webp|svg|bmp))$/i;
const PICTURE = /``(?:[^`\n]|`(?!`))+``|`[^`\n]+`|!\[\[(?<wiki>[^[\]\n]+)\]\]|!\[(?<alt>(?:\\.|[^[\]\\\n])*)\](?:\((?<to><[^<>\n]*>(?:\s+"[^"\n]*")?|(?:[^()\n]|\([^()\n]*\))*)\)|\[(?<id>[^[\]\n]*)\])(?:\{(?<look>[^{}\n]*)\})?|<img\b(?<tag>[^<>\n]*)\/?>/gi;

/** `shot 1.png "What it shows"`: the address and the title. */
function withTitle(to: string): [path: string, title: string] {
  const text = to.trim();
  const quote = text.at(-1);
  const at = quote === '"' || quote === "'" ? text.lastIndexOf(quote, text.length - 2) : -1;
  return at > 0 && !text[at - 1]!.trim() ? [text.slice(0, at).trim(), text.slice(at + 1, -1)] : [text, ""];
}

interface Picture {
  src: string;
  /** Percent of the text column. */
  width: number;
}

/**
 * The same text with every picture on a line of its own, as ![alt](picture:3
 * "caption"): the forms of Obsidian, HTML and paths with spaces become one,
 * and none is lost in the middle of a sentence. `pictures` are what the
 * numbers stand for.
 */
function takePictures(text: string): { text: string; pictures: Picture[] } {
  const pictures: Picture[] = [];
  const lines = withoutComments(text.split("\n"));
  eachLine(lines, (line, code, i) => {
    if (!code) lines[i] = shortSpaces(line);
  });
  const defined = new Map<string, string>();
  eachLine(lines, (line, code) => {
    const m = code ? null : /^ {0,3}\[([^[\]\n]+)\]:\s*<?([^\s<>]+)>?/.exec(line);
    if (m) defined.set(m[1]!.toLowerCase(), m[2]!);
  });
  const used = new Set<string>();
  const out: string[] = [];
  let waiting: string[] = [];
  eachLine(lines, (line, code) => {
    // A picture in a table goes below it.
    if (waiting.length && (code || !line.trim().startsWith("|"))) out.push(...waiting.splice(0), "");
    if (code || !/!\[|<img\b/i.test(line)) return void out.push(line);
    const found: string[] = [];
    const left = line.replace(PICTURE, (all: string, ...a: unknown[]) => {
      const g = a.at(-1) as Record<"wiki" | "alt" | "to" | "id" | "look" | "tag", string | undefined>;
      if (all.startsWith("`")) return all;
      const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(g.tag!)?.slice(1).find((v) => v !== undefined) ?? "";
      let path = "", alt = "", title = "";
      if (g.wiki) [path = "", alt = ""] = g.wiki.split("|");
      else if (g.tag !== undefined) [path, alt, title] = [attr("src"), attr("alt"), attr("title")];
      else {
        alt = g.alt!.replace(/\|\d+(?:x\d+)?$/, "").replace(/\\(.)/g, "$1");
        const id = (g.id || alt).toLowerCase();
        if (g.to === undefined) used.add(id);
        const to = g.to ?? defined.get(id) ?? "";
        [path, title] = withTitle(to);
        path = path.replace(/^<(.*)>$/, "$1");
      }
      if (!path.trim()) return all;
      const clean = (s: string) => (NO_CAPTION.test(s.trim()) ? "" : s.replace(/[\s"]+/g, " ").trim().slice(0, 300));
      const caption = clean(title) || clean(alt);
      // ![…](…){width="50%"}, as Pandoc and SysReptor have it.
      const width = Number(/\bwidth\s*[=:]\s*["']?(\d{1,3})%/.exec(g.look ?? "")?.[1] ?? 100);
      found.push(`![${clean(alt).replace(/[[\]\\]/g, "\\$&")}](picture:${pictures.push({ src: path.trim(), width: Math.min(100, Math.max(10, width)) }) - 1}${caption ? ` "${caption}"` : ""})`);
      return "";
    });
    if (!found.length) return void out.push(line);
    // Nothing but a bullet, an arrow or a quote sign was around it.
    if (/[\p{L}\p{N}]/u.test(left.replace(/^\s*\d+[.)]/, "")) || line.trim().startsWith("|")) out.push(left);
    if (line.trim().startsWith("|")) waiting.push(...found);
    else out.push(...found);
  });
  out.push(...waiting);
  return { text: out.filter((l) => !used.size || !used.has(/^ {0,3}\[([^[\]\n]+)\]:/.exec(l)?.[1]?.toLowerCase() ?? "")).join("\n"), pictures };
}

/** Without what an editor doesn't show either: <!-- notes -->, except in code. */
function withoutComments(lines: string[]): string[] {
  const last = lines.findLastIndex((l) => l.includes("-->"));
  if (last < 0) return lines;
  const out: string[] = [];
  let fence = "";
  let open = false;
  lines.forEach((text, i) => {
    let line = text;
    if (open) {
      const end = line.indexOf("-->");
      if (end < 0) return;
      open = false;
      line = line.slice(end + 3);
    } else {
      const mark = FENCE.exec(line)?.[1] ?? "";
      const inside = !!fence;
      if (!fence) fence = mark;
      else if (mark && line.trim() === mark && mark.startsWith(fence)) fence = "";
      if (inside || mark) return void out.push(line);
    }
    line = line.replace(/`[^`]*`|<!--.*?-->/g, (m) => (m.startsWith("`") ? m : ""));
    const start = line.replace(/`[^`]*`/g, (m) => " ".repeat(m.length)).indexOf("<!--");
    if (start >= 0 && i < last) {
      open = true;
      line = line.slice(0, start);
    }
    if (line.trim() || !text.trim()) out.push(line);
  });
  return out;
}

// ---------------------------------------------------------------------------
// The parts of a finding

/** Blocks as the editor takes them: pictures as figures, headings that fit below the title of a section. */
function tidy(blocks: DocNode[], pictures: Picture[]): DocNode[] {
  return blocks.flatMap((n): DocNode[] => {
    if (n.type === "image") {
      const picture = pictures[Number(/^picture:(\d+)$/.exec(String(n.attrs?.src))?.[1] ?? -1)];
      return picture ? [figure(picture.src, { alt: n.attrs?.alt, caption: n.attrs?.caption, width: picture.width })] : [];
    }
    // Code takes no other formatting.
    if (n.type === "text") return [n.marks?.some((m) => m.type === "code") ? { ...n, marks: [{ type: "code" }] } : n];
    if (!n.content) return [n];
    const content = tidy(n.content, pictures);
    if (n.type === "heading") return content.length ? [{ ...n, attrs: { level: Math.min(Number(n.attrs?.level), 4) }, content }] : [];
    return content.length || n.type === "paragraph" ? [{ ...n, content }] : [];
  });
}

const toBlocks = (markdown: string, pictures: Picture[]): DocNode[] => tidy(headingsFrom(3, markdownToBlocks(markdown, { full: true })), pictures);

/** Markdown that is one part of a finding already, such as a field in the export of another tool. */
export function readMarkdown(markdown: string, address: (src: string) => string = (src) => src): DocNode[] {
  const { text, pictures } = takePictures(markdown.replace(/\r\n?/g, "\n").replace(/\0/g, ""));
  return toBlocks(text, pictures.map((p) => ({ ...p, src: address(p.src) })));
}

/** One value a line: a list, a table, a block of code or just lines. */
export function linesOf(text: string): string[] {
  const rows = text.split("\n");
  return rows.flatMap((line, i) => {
    if (FENCE.test(line) || !line.trim() || /^\s*(?:\|\s*)?:?-{2,}/.test(line)) return [];
    if (line.trim().startsWith("|")) return /^\s*\|\s*:?-{2,}/.test(rows[i + 1] ?? "") ? [] : [line.replace(/^\s*\||\|\s*$/g, "").split("|").map((c) => c.trim()).filter(Boolean).join(" ")];
    return [line.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "")];
  });
}

const REQUEST = /^(?:the )?(?:http )?(?:request|forespørsel)$/i;
const RESPONSE = /^(?:the )?(?:http )?(?:response|respons|svar)$/i;
const caption = (s: string) => trimEndOf(words(s), " :").slice(0, 300);

/** Evidence: blocks of code, pictures and linked files, with the heading or the line above as caption. */
function readEvidence(part: Part, pictures: Picture[], internal: boolean): FileEvidence[] {
  const out: FileEvidence[] = [];
  const group = (title: string, text: string) => {
    const first = out.length;
    let before: string[] = [];
    const push = (e: Partial<FileEvidence>) => {
      while (before.at(-1) === "") before.pop();
      const near = caption(before.at(-1) ?? "");
      const said = RESPONSE.test(near) || REQUEST.test(near);
      if (said) before.pop();
      const line = !said && before.length === 1 && before[0]!.length <= 300 ? near : "";
      if (line) before = [];
      note();
      const last = out.length > first ? out.at(-1)! : null;
      if (e.kind === "http" && !e.request && last?.kind === "http" && last.request && !last.response) return void (last.response = e.response!);
      out.push(blankEvidence({ ...e, caption: e.caption || line || (out.length === first ? title : ""), internal }));
    };
    /** Text that is no caption is worth keeping too. */
    const note = () => {
      const body = before.join("\n").trim();
      before = [];
      const last = out.length > first ? out.at(-1)! : null;
      if (!body) return;
      if (last && !last.caption && body.length <= 300 && !body.includes("\n")) last.caption = caption(body);
      else out.push(blankEvidence({ kind: "note", body, caption: out.length === first ? title : "", internal }));
    };
    let code: string[] | null = null;
    let language = "";
    eachLine(text.split("\n"), (line, inside) => {
      if (inside) {
        if (!code) {
          code = [];
          language = FENCE.exec(line)?.[2]?.trim().toLowerCase() ?? "";
        } else code.push(line);
        return;
      }
      end();
      const picture = /^!\[[^\]]*\]\(picture:(\d+)(?: "([^"]*)")?\)$/.exec(line.trim());
      const file = /^(?:[-*+]\s+)?\[((?:\\.|[^[\]\\])*)\]\(\s*<?(?!https?:|mailto:|#)([^<>()\n]+?)>?\s*\)$/i.exec(line.trim());
      if (picture) push({ kind: "image", file: pictures[Number(picture[1])]!.src, caption: picture[2] ?? "" });
      else if (file) push({ kind: "file", file: file[2]!, caption: caption(file[1]!) });
      else if (line.trim() || before.length) before.push(line.trimEnd());
    });
    end();
    note();
    function end() {
      if (!code) return;
      // The last line is the fence, unless the block never ended.
      if (/^\s*(?:`{3,}|~{3,})\s*$/.test(code.at(-1) ?? "")) code.pop();
      const source = code.join("\n");
      code = null;
      if (!source.trim()) return;
      const p = readProof(source);
      const response = RESPONSE.test(caption(before.findLast(Boolean) ?? ""));
      if (p.kind === "http" || language === "http") push({ kind: "http", ...(p.kind === "http" ? { request: p.request, response: p.response } : response ? { response: source } : { request: source }) });
      else push({ body: source });
    }
  };
  group("", [part.rest, ...part.lines].join("\n"));
  for (const p of part.parts) group(caption(p.heading), contentOf(p));
  return out;
}

/** Its number elsewhere: "PT-26-014-F07:", "Finding 3 -", "2.1". It gets a new one here. */
const ABOUT_TITLE = /^(?:[A-ZÆØÅ]{2,}[\w-]*-F\d+|F-?\d{1,4}|(?:finding|vulnerability|vuln|issue|funn|sårbarhet)\s*#?\d{1,4}|#\d{1,4}|\d{1,3}(?:\.\d{1,3}){0,2})(?:\s*[.):]|\s+[–—-])\s+|^\d{1,3}(?:\.\d{1,3}){1,2}\s+/i;

/** "F-03: [High] SQL injection" → the title and the severity in it. */
function readTitle(heading: string): { title: string; severity: Severity | null } {
  let title = words(heading).replace(ABOUT_TITLE, "");
  let severity: Severity | null = null;
  title = title.replace(/^[[(]([\p{L}]+)[\])]\s*[:–—-]?\s*|\s*[[(]([\p{L}]+)[\])]$|^(critical|high|medium|low|kritisk|høy|middels|lav)(?::|\s+[–—-])\s+/iu, (all, a?: string, b?: string, c?: string) => {
    const said = severityWord((a ?? b ?? c)!);
    if (!said) return all;
    severity ??= said;
    return "";
  });
  return { title: title.replace(ABOUT_TITLE, "").replace(/\s*[.:]$/, "").slice(0, 300).trim(), severity };
}

function readFinding(part: Part, given: Values, pictures: Picture[], name: string): FileFinding {
  const { values, rest } = properties(part.lines);
  const heading = readTitle(part.heading);
  const texts: Record<NarrativeField, string[]> = { description: [rest.join("\n").trim()], impact: [], steps: [], recommendation: [] };
  const others: string[] = [];
  const evidence: FileEvidence[] = [];
  /** The level of the sections, for headings that are written anew. */
  const mark = "#".repeat(Math.min(6, ...part.parts.map((p) => p.level)));
  for (const p of part.parts) {
    const section = sectionOf(p.heading);
    const text = contentOf(p);
    if (section === "evidence" || section === "internal") evidence.push(...readEvidence(p, pictures, section === "internal"));
    else if (section && section in texts) {
      const list = texts[section as NarrativeField];
      const label = NARRATIVE_FIELDS.find((f) => f.key === section)!.label.toLowerCase();
      // A second one, such as "Proof of concept" after the steps, keeps its heading.
      if (text) list.push(list.some(Boolean) && nameOf(p.heading) !== label ? `${mark} ${p.heading}\n${text}` : text);
    } else if (section) {
      add(values, section, ["affected", "references", "tags"].includes(section) ? linesOf(text).map(section === "references" ? String : plainValue) : [text]);
      // Why it is rated like that is worth keeping.
      if (["severity", "cvss", "cwe", "owasp"].includes(section) && text.length > 120) others.push(`${p.raw}\n${text}`);
    }
    else others.push(`${p.raw}\n${contentOf({ ...p, rest: "" })}`);
  }
  // What stands in the text of the finding goes before what is on top of the file.
  const all = (s: Section) => values.get(s) ?? given.get(s) ?? [];
  const one = (s: Section) => (all(s)[0] ?? "").trim();
  const severityText = words(one("severity"));
  const written = NARRATIVE_FIELDS.map(({ key, label }) => ({ key, label, ...cutText([...texts[key], ...(key === "description" ? others : [])].filter(Boolean).join("\n\n")) }));
  return composeFinding({
    // On top of a file it is meant as the title, whatever it looks like.
    title: (given.get("title")?.[0] ?? "").trim() || heading.title || words(one("title")) || name,
    severity: severityIn(severityText) ?? heading.severity,
    severityText,
    cvss: all("cvss").join(" "),
    cwe: all("cwe").map(words),
    owasp: all("owasp").join(" "),
    affected: all("affected"),
    references: all("references"),
    tags: all("tags"),
    system: words(one("system")),
    evidence,
    texts: Object.fromEntries(written.map((w) => [w.key, toBlocks(w.text, pictures)])) as Record<NarrativeField, DocNode[]>,
    others: [],
    warnings: written.filter((w) => !w.whole).map((w) => tooLong(w.label)),
  });
}

/** The findings in a Markdown file. `fileName` is the title of last resort. */
export function readFindings(markdown: string, fileName: string): FindingFile {
  const clean = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\0/g, "");
  const { values, body } = frontMatter(clean);
  const { text, pictures } = takePictures(body);
  const root = outline(text);
  const name = (fileName.split(/[\\/]/).pop() ?? "").replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").trim() || "Finding";
  let parts = findingsIn(root);
  if (!parts.length) {
    // No names we know: a finding for every main heading, or one for the file.
    const main = root.parts.filter((p) => p.level === 1 && !sectionOf(p.heading));
    parts = main.length > 1 || (main.length === 1 && root.parts.length === 1) ? main : [root];
  }
  const [only] = parts;
  const alone = parts.length === 1;
  // Text above its title belongs to the only finding there is.
  const above = root.lines.filter((l) => l.trim());
  if (alone && only !== root && above.length) only!.lines.unshift(...root.lines, "");
  // For more than one, the title on top is that of the file.
  if (!alone) values.delete("title");
  if (only === root && !contentOf(root) && !values.size) return { findings: [], leftover: false };
  const inside = new Set<Part>();
  const cover = (p: Part) => void (inside.add(p), p.parts.forEach(cover));
  parts.forEach(cover);
  const outside = (p: Part): boolean => !inside.has(p) && (((p !== root || !alone) && [p.rest, ...p.lines].some((l) => l.trim())) || p.parts.some(outside));
  return { findings: parts.map((p) => readFinding(p, values, pictures, name)), leftover: outside(root) };
}

// ---------------------------------------------------------------------------
// The other way

export interface FindingToWrite extends Record<NarrativeField, DocNode | null>, Pick<FileFinding, "title" | "cvssVector" | "cwe" | "owasp" | "affected" | "references" | "tags" | "system"> {
  /** Its number where it came from, for people. */
  ref: string;
  severity: string;
  evidence: FileEvidence[];
}

/** A string in double quotes, the same in YAML as in JSON. */
const quoted = (s: string) => JSON.stringify(s.replace(/\p{Surrogate}/gu, "\uFFFD")).replace(/[\x7f-\x9f\u2028\u2029\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const line = (s: string) => docToMarkdown({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: s.replace(/\s+/g, " ").trim() || " " }] }] });

/** A block of code whose fence is longer than any inside. */
function block(source: string, language: string): string {
  const fence = "`".repeat(Math.max(3, ...(source.match(/`+/g) ?? []).map((m) => m.length + 1)));
  return `${fence}${language}\n${source.replace(/\r\n?/g, "\n").replace(/\n$/, "")}\n${fence}`;
}

/** Plain text stands in the file as it is, unless something in it would be read as Markdown. */
function written(note: string): string {
  const again = readFindings(`# A\n\n## Evidence\n\n### A\n\n${note}`, "").findings[0]?.evidence ?? [];
  return again.length === 1 && again[0]!.kind === "note" && again[0]!.body === note ? note : block(note, "text");
}

/** Headings inside a section go below it. */
function lower(doc: DocNode | null): DocNode | null {
  const least = Math.min(...(doc?.content ?? []).filter((n) => n.type === "heading").map((n) => Number(n.attrs?.level) || 1));
  return doc && { ...doc, content: (doc.content ?? []).map((n) => (n.type === "heading" ? { ...n, attrs: { ...n.attrs, level: (Number(n.attrs?.level) || 1) - least + 3 } } : n)) };
}

/** A finding as a file that `readFindings` gives back. `picture` is the path of an upload in a write-up, or null when it isn't there. */
export function writeFinding(f: FindingToWrite, picture: (assetId: string) => string | null = () => null): string {
  const list = (key: string, values: string[]) => (values.length ? [`${key}:`, ...values.map((v) => `  - ${quoted(v)}`)] : []);
  const text = (key: string, value: string) => (value ? [`${key}: ${quoted(value)}`] : []);
  const image = (n: DocNode) => {
    const path = n.attrs?.assetId ? picture(String(n.attrs.assetId)) : null;
    const words = String(n.attrs?.caption || n.attrs?.alt || "").replace(/[\s"]+/g, " ").trim();
    return path ? `![${words.replace(/[[\]\\]/g, "\\$&")}](${path})` : words && `*${line(words)}*`;
  };
  const section = (title: string, ...parts: string[]) => (parts.some(Boolean) ? [`## ${title}`, ...parts.filter(Boolean)] : []);
  const evidence = (internal: boolean) =>
    f.evidence
      .filter((e) => e.internal === internal)
      .flatMap((e, i) => [
        `### ${line(e.caption || `Evidence ${i + 1}`)}`,
        ...(e.request ? ["Request:", block(e.request, "http")] : []),
        ...(e.response ? ["Response:", block(e.response, "http")] : []),
        ...(e.file ? [`${e.kind === "image" ? "!" : ""}[${(e.caption || `Evidence ${i + 1}`).replace(/\s+/g, " ").replace(/[[\]\\]/g, "\\$&")}](${e.file})`] : []),
        ...(e.body ? [e.kind === "note" ? written(e.body) : block(e.body, "text")] : []),
      ]);
  return `${[
    ["---", ...text("ref", f.ref), ...text("title", f.title), `severity: ${f.severity}`, ...text("cvss", f.cvssVector), ...text("cwe", f.cwe), ...text("owasp", f.owasp), ...text("system", f.system), ...list("affected", f.affected), ...list("references", f.references), ...list("tags", f.tags), "---"].join("\n"),
    `# ${line(f.title)}`,
    ...NARRATIVE_FIELDS.flatMap(({ key, label }) => section(label, docToMarkdown(lower(f[key]), image))),
    ...section("Evidence", ...evidence(false)),
    ...section("Internal evidence", ...evidence(true)),
  ].join("\n\n")}\n`;
}
