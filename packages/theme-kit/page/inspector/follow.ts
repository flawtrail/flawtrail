import type { ThemeCode } from "@flawtrail/core";
import { compileTheme } from "@flawtrail/renderer";
import type { Program } from "@flawtrail/renderer/custom";
import { words, writtenAt } from "./find";

// After a save the same tag can be on another line. Both versions of a template are laid side
// by side, tag by tag, so that what was selected is found where it is now.

/** A tag of a template: where it is, and what it looks like. */
interface Tag {
  at: string;
  name: string;
  /** With its fixed attributes. */
  looks: string;
  /** The line it ends on. */
  to: number;
}

export function tagsOf(program: Program | undefined): Tag[] {
  const out: Tag[] = [];
  const visit = (n: Program["nodes"][number]): void => {
    if (n.t === "frag") return n.children.forEach(visit);
    if (n.t === "if") return n.branches.forEach((b) => visit(b.node));
    if (n.t === "for") return visit(n.body);
    if (n.t === "text" || n.t === "interp") return;
    const name = n.t === "el" ? n.tag : n.name;
    out.push({ at: n.at.join("."), name, looks: [name, ...n.attrs.map((a) => `${a.name}=${a.value}`)].join(" "), to: n.to });
    if (n.t === "el" || n.t === "engine") n.children.forEach(visit);
  };
  program?.nodes.forEach(visit);
  return out;
}

/** As many pairs as there can be with the same order in both. */
function pairs(a: Tag[], b: Tag[], same: (x: Tag, y: Tag) => boolean): [number, number][] {
  const most = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) most[i]![j] = same(a[i]!, b[j]!) ? most[i + 1]![j + 1]! + 1 : Math.max(most[i + 1]![j]!, most[i]![j + 1]!);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (same(a[i]!, b[j]!)) out.push([i++, j++]);
    else if (most[i + 1]![j]! >= most[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** Where each tag of one version is in the other, as "line.column". */
function moves(before: Program | undefined, after: Program | undefined): Map<string, string> {
  const [a, b] = [tagsOf(before), tagsOf(after)];
  const out = new Map<string, string>();
  const stayed = pairs(a, b, (x, y) => x.looks === y.looks);
  let [i, j] = [0, 0];
  // Between those that look the same: the same tag with another class, say.
  for (const [x, y] of [...stayed, [a.length, b.length] as const]) {
    const [left, right] = [a.slice(i, x), b.slice(j, y)];
    for (const [p, q] of pairs(left, right, (s, t) => s.name === t.name)) out.set(left[p]!.at, right[q]!.at);
    if (a[x] && b[y]) out.set(a[x].at, b[y].at);
    [i, j] = [x + 1, y + 1];
  }
  return out;
}

/** The words of an id as they are now, after the theme changed from one to the other. Null for a tag that is gone. */
export function follow(id: string, before: ThemeCode | null | undefined, after: ThemeCode | null | undefined): (string | null)[] {
  if (before === after || !before || !after || !words(id).some(writtenAt)) return words(id);
  const [old, now] = [compileTheme(before).programs, compileTheme(after).programs];
  const known = new Map<string, Map<string, string>>();
  return words(id).map((word) => {
    const at = writtenAt(word);
    if (!at) return word;
    const [file, place] = at.key.split(":") as [string, string];
    if (!known.has(file)) known.set(file, moves(old[file], now[file]));
    const to = known.get(file)!.get(place);
    return to ? word.replace(`:${place}`, `:${to}`) : null;
  });
}
