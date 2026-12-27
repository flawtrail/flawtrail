import data from "./attack.json";

// All techniques of ATT&CK for Enterprise. attack.json is made from MITRE's own
// file by ../scripts/data.ts.

export interface Technique {
  id: string;
  /** Its own name. That of a sub-technique is short for its parent's and this: see `nameOf`. */
  name: string;
  /** Places in `TACTICS`. */
  tactics: number[];
  about: string;
}
export interface List {
  domain: string;
  version: string;
  /** In the order of MITRE's matrix. */
  tactics: { id: string; name: string }[];
  techniques: Technique[];
}

export const LIST: List = data;
export const TACTICS = LIST.tactics;
const byId = new Map(LIST.techniques.map((t) => [t.id, t]));

export const parentOf = (id: string) => id.split(".")[0]!;
export const find = (id: string): Technique | undefined => byId.get(id.trim().toUpperCase());
/** As MITRE writes it: "Brute Force: Password Spraying". */
export function nameOf(t: Technique): string {
  const parent = t.id.includes(".") ? byId.get(parentOf(t.id)) : undefined;
  return parent ? `${parent.name}: ${t.name}` : t.name;
}
export const pageOf = (id: string) => `https://attack.mitre.org/techniques/${id.replace(".", "/")}/`;

/** Words of up to three letters only count at the start of a word: "rce" isn't about every "force" and "source". */
function has(text: string, word: string): boolean {
  if (word.length > 3) return text.includes(word);
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) if (!/[a-z0-9]/.test(text[i - 1] ?? "")) return true;
  return false;
}

/**
 * Techniques with every word somewhere in their number, name or description, the
 * closest first. Without text: all of them, or all of one tactic.
 */
export function search(text: string, tactic?: number): Technique[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const phrase = words.join(" ");
  const rank = (t: Technique): number => {
    const [id, own, full, about] = [t.id.toLowerCase(), t.name.toLowerCase(), nameOf(t).toLowerCase(), t.about.toLowerCase()];
    if (!words.every((w) => id.includes(w) || has(full, w) || has(about, w))) return 0;
    if (own === phrase) return 6;
    if (id.startsWith(phrase)) return 5;
    if (own.startsWith(phrase)) return 4;
    if (full.includes(phrase)) return 3;
    return words.every((w) => has(full, w)) ? 2 : 1;
  };
  return LIST.techniques
    .filter((t) => tactic === undefined || t.tactics.includes(tactic))
    .map((t) => ({ t, rank: rank(t) }))
    .filter((x) => x.rank)
    .sort((a, b) => (words.length ? b.rank - a.rank : 0) || (a.t.id < b.t.id ? -1 : 1))
    .map((x) => x.t);
}
