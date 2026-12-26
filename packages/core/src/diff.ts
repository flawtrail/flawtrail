import { diffArrays, diffWordsWithSpace } from "diff";
import { nodeText, type DocNode } from "./document";

// Version comparison: documents are flattened into readable blocks, blocks
// are aligned (LCS), and changed blocks get a word-level diff.

export interface FlatBlock {
  type: string;
  text: string;
  /** Heading level, list depth … */
  level: number;
}

export type WordPart = { value: string; added?: boolean; removed?: boolean };

export type DiffRow =
  | { kind: "same"; block: FlatBlock }
  | { kind: "added"; block: FlatBlock }
  | { kind: "removed"; block: FlatBlock }
  | { kind: "changed"; before: FlatBlock; after: FlatBlock; parts: WordPart[] };

export function flattenBlocks(doc: DocNode | null | undefined): FlatBlock[] {
  const out: FlatBlock[] = [];
  const visit = (n: DocNode, depth: number) => {
    switch (n.type) {
      case "heading":
        out.push({ type: "heading", text: nodeText(n), level: Number(n.attrs?.level ?? 1) });
        return;
      case "paragraph":
        out.push({ type: depth > 0 ? "item" : "paragraph", text: nodeText(n), level: depth });
        return;
      case "codeBlock":
        out.push({ type: "code", text: nodeText(n), level: 0 });
        return;
      case "figure":
        out.push({ type: "figure", text: `[Image] ${n.attrs?.caption ?? ""}`.trim(), level: 0 });
        return;
      case "componentBlock":
        out.push({ type: "component", text: `[${n.attrs?.name ?? "component"}] ${JSON.stringify(n.attrs?.props ?? {})}`, level: 0 });
        return;
      case "pageBreak":
        out.push({ type: "break", text: "— page break —", level: 0 });
        return;
      case "horizontalRule":
        out.push({ type: "break", text: "———", level: 0 });
        return;
      case "tableRow":
        out.push({ type: "row", text: (n.content ?? []).map((c) => nodeText(c).trim()).join(" │ "), level: 0 });
        return;
      case "bulletList":
      case "orderedList":
      case "taskList":
        for (const item of n.content ?? []) visit(item, depth + 1);
        return;
      default:
        for (const c of n.content ?? []) visit(c, depth);
    }
  };
  for (const b of doc?.content ?? []) visit(b, 0);
  return out.filter((b) => b.text.trim() !== "" || b.type === "break");
}

function key(b: FlatBlock): string {
  return `${b.type}:${b.level}:${b.text}`;
}

function similarity(a: string, b: string): number {
  const wa = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const wb = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  if (!wa.size && !wb.size) return 1;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return (2 * common) / (wa.size + wb.size);
}

export function diffDocuments(before: DocNode | null | undefined, after: DocNode | null | undefined): DiffRow[] {
  const a = flattenBlocks(before);
  const b = flattenBlocks(after);
  const parts = diffArrays(a.map(key), b.map(key));
  const rows: DiffRow[] = [];
  let ia = 0;
  let ib = 0;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p]!;
    const n = part.count ?? part.value.length;
    if (!part.added && !part.removed) {
      for (let i = 0; i < n; i++) rows.push({ kind: "same", block: b[ib + i]! });
      ia += n;
      ib += n;
      continue;
    }
    if (part.removed) {
      const next = parts[p + 1];
      const removed = a.slice(ia, ia + n);
      ia += n;
      if (next?.added) {
        const m = next.count ?? next.value.length;
        const added = b.slice(ib, ib + m);
        ib += m;
        p++;
        // Pair removed/added blocks of the same type that are similar enough.
        const used = new Set<number>();
        for (const r of removed) {
          let best = -1;
          let bestScore = 0.35;
          added.forEach((x, j) => {
            if (used.has(j) || x.type !== r.type) return;
            const s = similarity(r.text, x.text);
            if (s > bestScore) {
              best = j;
              bestScore = s;
            }
          });
          if (best >= 0) {
            used.add(best);
            const x = added[best]!;
            rows.push({ kind: "changed", before: r, after: x, parts: diffWordsWithSpace(r.text, x.text).map((d) => ({ value: d.value, added: d.added || undefined, removed: d.removed || undefined })) });
          } else {
            rows.push({ kind: "removed", block: r });
          }
        }
        added.forEach((x, j) => {
          if (!used.has(j)) rows.push({ kind: "added", block: x });
        });
      } else {
        for (const r of removed) rows.push({ kind: "removed", block: r });
      }
      continue;
    }
    // pure addition
    for (let i = 0; i < n; i++) rows.push({ kind: "added", block: b[ib + i]! });
    ib += n;
  }
  return rows;
}

export function diffStats(rows: DiffRow[]): { added: number; removed: number; changed: number } {
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const r of rows) {
    if (r.kind === "added") added++;
    else if (r.kind === "removed") removed++;
    else if (r.kind === "changed") changed++;
  }
  return { added, removed, changed };
}

/** Word-level diff of two passages (AI proposals, single blocks). */
export function diffWords(before: string, after: string): WordPart[] {
  return diffWordsWithSpace(before, after).map((p) => ({ value: p.value, ...(p.added ? { added: true } : {}), ...(p.removed ? { removed: true } : {}) }));
}
