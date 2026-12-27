import { find, nameOf, pageOf, TACTICS, type Technique } from "./list.ts";

// What is stored with a finding. It has the names and tactics too, because a
// report can't look anything up, and because a finding keeps what somebody
// chose when a later ATT&CK renames it.

/** The key in the plugin's storage. plugin.json says that reports show it. */
export const KEY = "techniques";
export const MOST = 20;

export interface Mark {
  id: string;
  name: string;
  url: string;
  /** `order`: its place in MITRE's matrix. */
  tactics: { id: string; name: string; order: number }[];
}

export const markOf = (t: Technique): Mark => ({ id: t.id, name: nameOf(t), url: pageOf(t.id), tactics: t.tactics.map((order) => ({ ...TACTICS[order]!, order })) });

export const readMarks = (stored: unknown): Mark[] => (Array.isArray(stored) ? (stored as Mark[]) : []);

/** By tactic, in the order of the matrix, then by number. */
export const inOrder = (marks: Mark[]): Mark[] => [...marks].sort((a, b) => (a.tactics[0]?.order ?? 99) - (b.tactics[0]?.order ?? 99) || (a.id < b.id ? -1 : 1));

/** The marks for these numbers. What a finding has already stays as it was stored. */
export function marksFor(ids: string[], before: Mark[]): Mark[] {
  const kept = new Map(before.map((m) => [m.id, m]));
  const wanted = [...new Set(ids.map((id) => id.trim().toUpperCase()))];
  const unknown = wanted.filter((id) => !kept.has(id) && !find(id));
  if (unknown.length) throw new Error(`${unknown.slice(0, 5).join(", ")} ${unknown.length === 1 ? "isn't" : "aren't"} in the list of this plugin. Search for the technique to get its number.`);
  if (wanted.length > MOST) throw new Error(`A finding can have ${MOST} techniques. Keep the ones that say most about it.`);
  return inOrder(wanted.map((id) => kept.get(id) ?? markOf(find(id)!)));
}
