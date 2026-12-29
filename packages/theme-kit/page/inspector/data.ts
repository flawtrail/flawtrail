import { findComponent, type Drawn } from "@flawtrail/renderer";
import type { Data, Value } from "../../src/inspection";
import { componentTitle } from "@flawtrail/core";
import { idOf, words, type Surface } from "./find";

// What was known where an element was drawn: enough to see why it looks as it does, and never
// the whole report. Lists and texts are cut, and say how much of them is missing.

const DEEP = 4;
const ITEMS = 20;
const LONG = 200;
/** For all of it together: one finding has a few hundred values in it. */
const ALL = 400;

interface Room {
  left: number;
}
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function valueOf(name: string, v: unknown, room: Room, deep = DEEP): Value {
  room.left--;
  const plain = (kind: Value["kind"], text: string): Value => ({ name: cut(name, 120), kind, text: cut(text, LONG), items: [], more: 0 });
  if (v === null || v === undefined || typeof v === "function" || typeof v === "symbol") return plain("nothing", "nothing");
  if (typeof v === "boolean") return plain("yes or no", v ? "yes" : "no");
  if (typeof v === "number" || typeof v === "bigint") return plain("number", String(v));
  if (typeof v === "string") return plain("text", v);
  const isList = Array.isArray(v);
  const entries = Object.entries(v as object).filter(([, x]) => typeof x !== "function");
  const items: Value[] = [];
  if (deep) for (const [key, x] of entries.slice(0, ITEMS)) if (room.left > 0) items.push(valueOf(isList ? String(Number(key) + 1) : key, x, room, deep - 1));
  const count = `${entries.length} ${entries.length === 1 ? (isList ? "item" : "value") : isList ? "items" : "values"}`;
  return { ...plain(isList ? "list" : "object", count), items, more: entries.length - items.length };
}

export function dataOf(el: Element, { ctx }: Surface): Data {
  const drawn = ctx.trace?.drawn;
  const said = words(idOf(el));
  /** From itself outwards: what each tag around it knew. */
  const around: Drawn[] = [];
  for (let n = said.length; n > 0; n--) {
    const d = drawn?.get(said.slice(0, n).join(" "));
    if (d) around.push(d);
  }
  const room = { left: ALL };
  const owner = around.find((d) => d.component)?.component;
  const def = owner && findComponent(ctx, owner.name);
  // What Flawtrail draws itself reads nothing of its own.
  const own = drawn?.get(idOf(el));
  return {
    component: owner
      ? { name: owner.name.slice(0, 80), label: (def?.label ?? componentTitle(owner.name)).slice(0, 120), props: Object.entries(owner.values).filter(([n]) => !n.startsWith("data-")).slice(0, 40).map(([n, v]) => valueOf(n, v, room)) }
      : null,
    values: (own?.values() ?? []).slice(0, 40).map(([n, v]) => valueOf(n, v, room)),
    loops: around
      .reverse()
      .flatMap((d) => d.turns)
      .slice(-12)
      .map((t) => ({ n: t.n + 1, of: t.of, names: t.names.slice(0, 4).map(([n, v]) => valueOf(n, v, room, 2)) })),
  };
}
