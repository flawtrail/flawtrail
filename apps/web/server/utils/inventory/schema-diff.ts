// Compare the stored JSON only. Never resolve a reference or interpret a description.
type ObjectValue = Record<string, unknown>;
const object = (v: unknown): v is ObjectValue => v !== null && typeof v === "object" && !Array.isArray(v);
const segment = (key: string) => "/" + key.replaceAll("~", "~0").replaceAll("/", "~1");
type Kind = "added" | "removed" | "changed";
interface Change {
  kind: Kind;
  path: string;
  beforePath?: string;
  before?: string;
  after?: string;
}

// Treat named parameters and sets as unordered. Use real array indices in the pointers.
// Duplicates and unfamiliar structures fall back to a positional comparison.
function keyedIndices(values: unknown[], field: string) {
  const result = new Map<string, number>();
  for (const [i, v] of values.entries()) {
    let key: string;
    if (field === "parameters" && object(v) && typeof v.name === "string" && typeof v.in === "string") key = JSON.stringify([v.in, v.name]);
    else if (field === "parameters" && object(v) && typeof v.$ref === "string") key = v.$ref;
    else if (["required", "enum", "tags", "type"].includes(field) && (v === null || typeof v !== "object")) key = JSON.stringify(v);
    else return;
    if (result.has(key)) return;
    result.set(key, i);
  }
  return result;
}

function preview(value: unknown, field: string, agent: boolean) {
  if (value === undefined) return;
  if (agent) {
    // Agents can see field locations and contract constraints. Never return arbitrary strings or subtrees.
    if (field === "type" && typeof value === "string" && ["object", "array", "integer", "number", "string", "boolean", "null"].includes(value)) return value;
    if (typeof value === "boolean" && ["required", "deprecated", "nullable", "readOnly", "writeOnly", "additionalProperties"].includes(field)) return String(value);
    if (typeof value === "number" && ["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems"].includes(field)) return String(value);
    return;
  }
  const text = JSON.stringify(value);
  return text.length > 300 ? text.slice(0, 299) + "…" : text;
}

export function compareOperations(left: unknown, right: unknown, page: number, agent: boolean) {
  const counts = { added: 0, removed: 0, changed: 0 };
  const changes: Change[] = [];
  const per = 25;
  const start = (page - 1) * per;
  const location = (path: string) => agent && path.length > 512 ? path.slice(0, 255) + "…" + path.slice(-256) : path;
  let total = 0;
  function visit(a: unknown, b: unknown, field: string, oldPath: string, newPath: string): void {
    if (a === b) return;
    if (object(a) && object(b)) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        const suffix = segment(key);
        visit(Object.hasOwn(a, key) ? a[key] : undefined, Object.hasOwn(b, key) ? b[key] : undefined, key, oldPath + suffix, newPath + suffix);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      const first = keyedIndices(a, field);
      const second = keyedIndices(b, field);
      if (first && second) {
        for (const key of new Set([...first.keys(), ...second.keys()])) {
          const i = first.get(key), j = second.get(key);
          visit(i === undefined ? undefined : a[i], j === undefined ? undefined : b[j], field, oldPath + "/" + i, newPath + "/" + j);
        }
      } else {
        for (let i = 0; i < Math.max(a.length, b.length); i++) visit(a[i], b[i], field, oldPath + "/" + i, newPath + "/" + i);
      }
      return;
    }
    const kind = a === undefined ? "added" : b === undefined ? "removed" : "changed";
    counts[kind]++;
    if (total++ < start || changes.length >= per) return;
    const path = kind === "removed" ? oldPath : newPath;
    const beforePath = kind === "changed" && oldPath !== newPath ? oldPath : undefined;
    changes.push({ kind, path: location(path), beforePath: beforePath && location(beforePath), before: preview(a, field, agent), after: preview(b, field, agent) });
  }
  visit(left, right, "", "", "");
  return { counts, changes, total, page, per, nextPage: start + per < total ? page + 1 : null };
}
