import { z } from "zod";

/** A ProseMirror / TipTap JSON node. Narrative fields and report sections are stored in this shape. */
export interface DocNode {
  type: string;
  attrs?: Record<string, any>;
  content?: DocNode[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
}

export const EMPTY_DOC: DocNode = { type: "doc", content: [{ type: "paragraph" }] };

/** A report is a draft until it is delivered; delivered versions are final (no draft watermark). */
export const REPORT_STATUSES = ["draft", "final"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_META: Record<ReportStatus, { label: string }> = {
  draft: { label: "Draft" },
  final: { label: "Final" },
};

/** The code of a language: "en", "nb", "pt-BR". Which ones there are, the folders in /locales say. */
export type Language = string;
export const languageSchema = z.string().max(20).regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/, "This isn't the code of a language");

/** Metadata the renderer needs besides the body: cover, header/footer tokens, labels. */
export const documentMetaSchema = z.object({
  title: z.string().max(300).default("Untitled"),
  subtitle: z.string().max(500).default(""),
  reference: z.string().max(80).default(""),
  versionLabel: z.string().max(40).default(""),
  author: z.string().max(200).default(""),
  /** Who it is made for, when that is a customer. */
  customer: z.string().max(200).default(""),
  date: z.string().default(""),
  label: z.string().max(60).default(""),
  language: languageSchema.default("en"),
  status: z.enum(REPORT_STATUSES).default("draft"),
  fields: z.record(z.string(), z.unknown()).default({}),
});
export type DocumentMeta = z.infer<typeof documentMetaSchema>;

export function defaultMeta(partial: Partial<DocumentMeta> = {}): DocumentMeta {
  return documentMetaSchema.parse(partial);
}

// ---------------------------------------------------------------------------
// Walking documents

export function walk(node: DocNode | null | undefined, visit: (n: DocNode, parent: DocNode | null, index: number) => void | false, parent: DocNode | null = null, index = 0): void {
  if (!node) return;
  if (visit(node, parent, index) === false) return;
  node.content?.forEach((child, i) => walk(child, visit, node, i));
}

/** Adds many at once. `push(...more)` has no room for the hundred thousand that a hostile file can have. */
export function append<T>(list: T[], more: Iterable<T>): void {
  for (const x of more) list.push(x);
}

/** Concatenated text of a node (no separators inside a block). */
export function nodeText(node: DocNode | null | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (node.type === "componentInline") return componentPlainText(node);
  return (node.content ?? []).map(nodeText).join("");
}

function componentPlainText(node: DocNode): string {
  const p = node.attrs?.props ?? {};
  const candidate = p.label ?? p.text ?? p.value ?? "";
  return typeof candidate === "string" ? candidate : "";
}

const BLOCK_TYPES = new Set([
  "paragraph", "heading", "blockquote", "codeBlock", "listItem", "taskItem", "tableCell", "tableHeader", "callout",
]);

/** Plain text with one line per block, for search, word counts and AI context. */
export function docPlainText(doc: DocNode | null | undefined): string {
  const lines: string[] = [];
  walk(doc, (n) => {
    if (n.type === "paragraph" || n.type === "heading" || n.type === "codeBlock") {
      const t = nodeText(n).trim();
      if (t) lines.push(t);
      return false;
    }
    if (n.type === "figure") {
      const c = String(n.attrs?.caption ?? "").trim();
      if (c) lines.push(c);
      return false;
    }
    if (n.type === "componentBlock") {
      const props = n.attrs?.props ?? {};
      const texts = Object.values(props).filter((v): v is string => typeof v === "string" && v.length > 2 && !/^#[0-9a-f]{3,8}$/i.test(v));
      if (texts.length) lines.push(texts.join(" · "));
      return false;
    }
    return undefined;
  });
  return lines.join("\n");
}

/** Whether there is anything in it. A picture says something as well, also without a caption. */
export function isWritten(doc: DocNode | null | undefined): boolean {
  if (docPlainText(doc).trim()) return true;
  let found = false;
  walk(doc, (n) => void (found ||= n.type === "figure" || n.type === "componentBlock"));
  return found;
}

export function wordCount(text: string): number {
  const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}

export interface OutlineItem {
  /** Index among headings in the document (stable for a given content). */
  index: number;
  level: number;
  text: string;
  /** Hierarchical number "2.1" when headings are numbered. */
  number: string;
  /** DOM id the renderer gives the heading. */
  id: string;
}

export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "section";
}

/** Headings in document order with hierarchical numbers and stable ids. */
export function docOutline(doc: DocNode | null | undefined, maxLevel = 4): OutlineItem[] {
  const out: OutlineItem[] = [];
  const counters = [0, 0, 0, 0, 0, 0];
  const used = new Map<string, number>();
  let index = 0;
  for (const block of doc?.content ?? []) {
    if (block.type !== "heading") continue;
    const level = Math.min(Math.max(Number(block.attrs?.level ?? 1), 1), 6);
    counters[level - 1]! += 1;
    for (let i = level; i < counters.length; i++) counters[i] = 0;
    const number = counters.slice(0, level).map((c) => (c === 0 ? 1 : c)).join(".");
    const text = nodeText(block).trim();
    const base = `h-${slugify(text)}`;
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    const id = n === 0 ? base : `${base}-${n + 1}`;
    if (level <= maxLevel) out.push({ index, level, text, number, id });
    index++;
  }
  return out;
}

/** Thread ids of every `comment` mark still present in the document. */
export function commentThreadIds(doc: DocNode | null | undefined): Set<string> {
  const ids = new Set<string>();
  walk(doc, (n) => {
    for (const m of n.marks ?? []) if (m.type === "comment" && m.attrs?.threadId) ids.add(String(m.attrs.threadId));
  });
  return ids;
}

/** Light structural validation for stored JSON (the editor schema does the real work). */
export const docNodeSchema: z.ZodType<DocNode> = z.lazy(() =>
  z.object({
    type: z.string().min(1).max(64),
    attrs: z.record(z.string(), z.any()).optional(),
    content: z.array(docNodeSchema).max(20000).optional(),
    marks: z.array(z.object({ type: z.string(), attrs: z.record(z.string(), z.any()).optional() })).optional(),
    text: z.string().optional(),
  }),
);
