import type { SourceMapping } from "./policy";

// Which of a source's own fields goes where, as an administrator chose under Sources. The intake does this for
// everybody, so a plugin or an agent sends its fields, or its whole record, as it has them.

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * What a path leads to in what a source sent: support_group, location.country, services.0.port. Without a number a list
 * on the way gives one value for each in it. Undefined: there is nothing there.
 */
export function valueAt(from: unknown, path: string): unknown {
  if (Array.isArray(from)) {
    const [, index, rest] = /^(\d{1,6})(?:\.(.+))?$/.exec(path) ?? [];
    if (index !== undefined) return rest === undefined ? from[Number(index)] : valueAt(from[Number(index)], rest);
    const all = from.flatMap((x) => valueAt(x, path) ?? []);
    return all.length ? all : undefined;
  }
  if (!isObject(from)) return undefined;
  if (Object.hasOwn(from, path)) return from[path];
  // Some have dots in their names, so the longest name comes first.
  for (let dot = path.lastIndexOf("."); dot > 0; dot = path.lastIndexOf(".", dot - 1)) {
    const key = path.slice(0, dot);
    if (Object.hasOwn(from, key)) return valueAt(from[key], path.slice(dot + 1));
  }
  return undefined;
}

export interface Mapped {
  from: string;
  to: string;
  raw: unknown;
  value: unknown;
}
/** The fields that a source sent under the names they have here. First its fields are looked through, then its record. */
export function applyMapping(given: Readonly<Record<string, unknown>>, record: unknown, mapping: Pick<SourceMapping, "fields">): { fields: Record<string, unknown>; mapped: Mapped[] } {
  const fields = { ...given };
  const mapped: Mapped[] = [];
  for (const { from, to, values } of mapping.fields) {
    const raw = Object.hasOwn(given, from) ? given[from] : valueAt(record, from);
    if (raw === undefined) continue;
    delete fields[from];
    const here = (v: unknown) => (["string", "number", "boolean"].includes(typeof v) && Object.hasOwn(values, String(v)) ? values[String(v)] : v);
    mapped.push({ from, to, raw, value: Array.isArray(raw) ? raw.map(here) : here(raw) });
  }
  for (const m of mapped) fields[m.to] = m.value;
  return { fields, mapped };
}

/** The paths in a record that lead to a value, with the first one there: what somebody can choose from. */
export function pathsIn(record: unknown, most = 300): { path: string; sample: string }[] {
  const out = new Map<string, string>();
  const walk = (v: unknown, path: string, depth: number): void => {
    if (out.size >= most || depth > 8) return;
    if (Array.isArray(v)) for (const x of v.slice(0, 5)) walk(x, path, depth + 1);
    else if (isObject(v)) for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, depth + 1);
    else if (path && path.length <= 120 && v !== null && v !== "" && !out.has(path)) out.set(path, String(v).slice(0, 80));
  };
  walk(record, "", 0);
  return [...out].map(([path, sample]) => ({ path, sample }));
}
