import { NARRATIVE_KEYS, type NarrativeField } from "./security/finding";
import { docPlainText, isWritten, type DocNode } from "./document";
import { withoutSynonyms } from "./synonyms";

// Has this been found before? Findings of other engagements that are about the
// same thing, told by their title, CWE, system and template. It only suggests:
// whoever writes the finding decides.

export interface SimilarFacts {
  title: string;
  cwe: string;
  systemId: string | null;
  templateId?: string | null;
}

const SMALL = new Set(
  "a an and any are as at be by can for from has have in into is it its no not of on or other over that the their through to via when with without " .concat(
    "av den det en er et fra har hos i ikke kan med og på seg som til uten ved",
  ).split(" "),
);
/** refunds → refund, policies → policy. Rough, and the same on both sides. */
const singular = (w: string) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/** What a title is about: its words in the singular, with "XSS" and "cross-site scripting" as one. */
export function titleWords(title: string, groups: readonly (readonly string[])[] = []): Set<string> {
  const words = withoutSynonyms(title.toLowerCase().replace(/['’]s\b/g, ""), groups).match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((w) => w.length > 1 && !SMALL.has(w)).map(singular));
}

/** How much two findings are alike: 0 when they aren't, and more the surer it is. */
export function similarity(a: SimilarFacts, b: SimilarFacts, groups: readonly (readonly string[])[] = []): number {
  const [x, y] = [titleWords(a.title, groups), titleWords(b.title, groups)];
  const shared = [...x].filter((w) => y.has(w)).length;
  const title = x.size + y.size ? (2 * shared) / (x.size + y.size) : 0;
  const sameCwe = !!a.cwe && a.cwe === b.cwe;
  const sameSystem = !!a.systemId && a.systemId === b.systemId;
  const sameTemplate = !!a.templateId && a.templateId === b.templateId;
  if (!sameTemplate && title < 0.5 && !(sameCwe && (sameSystem || title >= 0.2))) return 0;
  return title + (sameTemplate ? 0.5 : 0) + (sameCwe ? 0.3 : 0) + (sameSystem ? 0.2 : 0);
}

/** The parts of a write-up that can be used again. How it was reproduced belongs to the test it comes from. */
export const REUSED_PARTS = ["description", "impact", "recommendation"] as const satisfies NarrativeField[];

/** A text to use in another engagement: without comments, and without pictures, which only that engagement's team can open. */
export function reusableText(doc: DocNode | null | undefined): DocNode | null {
  const clean = (n: DocNode): DocNode | null => {
    if (n.type === "figure" || n.type === "image" || /"assetId":"/.test(JSON.stringify(n.attrs ?? {}))) return null;
    const content = n.content?.map(clean).filter((c) => !!c);
    const marks = n.marks?.filter((m) => m.type !== "comment");
    return {
      ...n,
      ...(n.content ? { content: content!.length || !n.content.length ? content : [{ type: "paragraph" }] } : {}),
      ...(n.marks ? { marks } : {}),
    };
  };
  const out = doc ? clean(doc) : null;
  return out && docPlainText(out).trim() ? out : null;
}

type WriteUp = Partial<Record<NarrativeField, unknown>>;
export const writtenParts = (f: WriteUp): NarrativeField[] => NARRATIVE_KEYS.filter((k) => isWritten(f[k] as DocNode | null | undefined));
