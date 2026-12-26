import { z } from "zod";

// Search synonyms: groups of terms that mean the same, so a search for "xss"
// also finds "cross-site scripting". A search never changes what is stored.

/** More variants than this add noise, not results. */
const MAX_VARIANTS = 12;

const term = z.string().trim().toLowerCase().transform((t) => t.replace(/\s+/g, " ")).pipe(z.string().min(2, "Use at least two characters per term.").max(80, "Keep each term under 80 characters."));

export const synonymTermsSchema = z
  .array(term)
  .max(20, "A group holds up to 20 terms.")
  .transform((terms) => [...new Set(terms)])
  .refine((terms) => terms.length >= 2, "Add at least two terms that mean the same.");

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Where `needle` stands as whole words in `text` after `from`, or -1. */
function wordIndex(text: string, needle: string, from = 0): number {
  for (let i = text.indexOf(needle, from); i >= 0; i = text.indexOf(needle, i + 1)) {
    if (!isWordChar(text[i - 1]) && !isWordChar(text[i + needle.length])) return i;
  }
  return -1;
}

/**
 * The search itself, then the same search with each known term swapped for
 * its synonyms: "stored xss" → ["stored xss", "stored cross-site scripting"].
 */
export function searchVariants(query: string, groups: readonly (readonly string[])[]): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return [];
  const variants = [q];
  for (const group of groups) {
    // The longest match wins: "sql injection" before "sql".
    const found = [...group].sort((a, b) => b.length - a.length).find((t) => wordIndex(q, t) >= 0);
    if (!found) continue;
    for (const v of [...variants]) {
      const at = wordIndex(v, found);
      if (at < 0) continue;
      for (const other of group) {
        if (variants.length >= MAX_VARIANTS) return variants;
        const next = v.slice(0, at) + other + v.slice(at + found.length);
        if (!variants.includes(next)) variants.push(next);
      }
    }
  }
  return variants;
}

/** The text with every known term as one word per group, so that two texts that mean the same compare as the same. */
export function withoutSynonyms(text: string, groups: readonly (readonly string[])[]): string {
  let out = text.toLowerCase();
  groups.forEach((group, n) => {
    const word = `synonym${n}`;
    for (const t of [...group].sort((a, b) => b.length - a.length)) {
      for (let at = wordIndex(out, t); at >= 0; at = wordIndex(out, t, at + word.length)) out = out.slice(0, at) + word + out.slice(at + t.length);
    }
  });
  return out;
}

/** The groups a new installation starts with; Library → Search synonyms can add them later too. */
export const COMMON_SYNONYMS: string[][] = [
  ["xss", "cross-site scripting"],
  ["csrf", "xsrf", "cross-site request forgery"],
  ["ssrf", "server-side request forgery"],
  ["idor", "bola", "insecure direct object reference", "broken object level authorization"],
  ["bfla", "broken function level authorization"],
  ["sqli", "sql injection"],
  ["ssti", "server-side template injection"],
  ["xxe", "xml external entity"],
  ["rce", "remote code execution"],
  ["lfi", "local file inclusion"],
  ["rfi", "remote file inclusion"],
  ["path traversal", "directory traversal"],
  ["dos", "denial of service"],
  ["mitm", "man-in-the-middle"],
  ["mfa", "2fa", "multi-factor", "two-factor"],
  ["jwt", "json web token"],
  ["csp", "content security policy", "content-security-policy"],
  ["hsts", "strict transport security", "strict-transport-security"],
  ["cors", "cross-origin resource sharing"],
  ["tls", "ssl"],
  ["privesc", "privilege escalation"],
];
