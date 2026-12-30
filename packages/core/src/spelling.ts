import { z } from "zod";
import { languageSchema } from "./document";

// What the editor and the server exchange when text is checked for spelling
// and grammar. The checker itself is a LanguageTool server the operator runs.

/** The longest text one request may carry. */
export const SPELLING_MAX_CHARS = 20_000;

export const spellingRequestSchema = z.object({
  text: z.string().min(1).max(SPELLING_MAX_CHARS),
  language: languageSchema,
});

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** For the names a text is about (a customer, a system, a colleague): whether every word of a marked place is in one of them. "Mossgate's" counts. */
export function namesKnown(names: Iterable<string>): (marked: string) => boolean {
  const known = new Set([...names].flatMap(wordsOf));
  return (marked) => {
    const words = wordsOf(marked.replace(/['’]s\b/gi, ""));
    return words.length > 0 && words.every((w) => known.has(w));
  };
}

export const SPELLING_KINDS = ["spelling", "grammar", "style"] as const;
export type SpellingKind = (typeof SPELLING_KINDS)[number];

export interface SpellingIssue {
  /** Position in the text that was sent, in UTF-16 units (JavaScript string offsets). */
  offset: number;
  length: number;
  kind: SpellingKind;
  /** The rule that fired, so one rule can be ignored for one phrase. */
  rule: string;
  /** Two or three words: "Wrong article". Can be empty. */
  label: string;
  message: string;
  replacements: string[];
}
