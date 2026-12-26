import { isName, partsOf, repositoryIn } from "../../shared/src/github.ts";

// What people paste or fill in, before GitHub is asked about it.

export interface Lines {
  from: number;
  to: number;
}
export type Target =
  /** `rest` is the branch, tag or commit and then the path: where one ends only GitHub knows, as a branch can be feature/search. */
  | { kind: "code"; repository: string; rest: string[]; lines: Lines | null }
  | { kind: "pull"; repository: string; number: number }
  | { kind: "commit"; repository: string; ref: string };

export const lineRange = (from: number, to: number): Lines => ({ from: Math.min(from, to), to: Math.max(from, to) });

/** #L40, #L40-L52, and #L40C3-L52C10 as GitHub makes it for a selection. */
function linesIn(hash: string): Lines | null {
  const [, from, to = from] = /^L(\d{1,7})(?:C\d+)?(?:-L?(\d{1,7})(?:C\d+)?)?$/.exec(hash) ?? [];
  return from && Number(from) && Number(to) ? lineRange(Number(from), Number(to)) : null;
}

const ALLOWED = "Paste the address of a file, a pull request or a commit.";

export function read(address: string, site: string): Target {
  const at = partsOf(address, site);
  if (!at) throw new Error(/^https?:\/\//i.test(address.trim()) ? `That isn't an address at ${new URL(site).host}. ${ALLOWED}` : `That isn't a full address. ${ALLOWED}`);
  const [owner = "", name = "", what, ...rest] = at.parts;
  const repository = repositoryIn(`${owner}/${name}`, site);
  if (!repository) throw new Error(ALLOWED);
  if (what && ["blob", "blame", "raw", "edit"].includes(what) && rest.length > 1) return { kind: "code", repository, rest, lines: linesIn(at.hash) };
  if (what === "pull" && /^\d{1,10}$/.test(rest[0] ?? "")) return { kind: "pull", repository, number: Number(rest[0]) };
  if ((what === "commit" || what === "commits") && /^[0-9a-f]{7,64}$/i.test(rest[0] ?? "")) return { kind: "commit", repository, ref: rest[0]! };
  if (what === "tree") throw new Error("That is a folder. Open a file in it, choose the lines, and paste that address.");
  if (what === "issues") throw new Error("That is an issue. It belongs in the finding's Ticket field.");
  throw new Error(ALLOWED);
}

/** A file somebody picked: "40", "40-52" or no lines at all. */
export function picked({ repository, branch, path, lines }: Record<"repository" | "branch" | "path" | "lines", string>, site: string): { repository: string; ref: string; path: string[]; lines: Lines | null } {
  const name = repositoryIn(repository, site);
  const parts = path.split("/").filter(Boolean);
  if (!name) throw new Error("Choose a repository.");
  if (!branch || !branch.split("/").every(isName)) throw new Error("Choose a branch, a tag or a commit.");
  if (!parts.length || !parts.every(isName)) throw new Error("Choose a file.");
  const [, from, to = from] = /^(\d{1,7})(?:\s*[-–:]\s*(\d{1,7}))?$/.exec(lines) ?? [];
  if (lines && !(Number(from) && Number(to))) throw new Error("Write the lines as 40 or 40-52.");
  return { repository: name, ref: branch, path: parts, lines: from ? lineRange(Number(from), Number(to)) : null };
}
