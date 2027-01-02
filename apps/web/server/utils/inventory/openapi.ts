import { createHash } from "node:crypto";
import { canonical, HTTP_METHODS } from "@flawtrail/core/inventory";
import { parseDocument } from "yaml";

export const OPENAPI_BYTES = 5 * 1024 * 1024;
type Fields = Record<string, unknown>;
const object = (value: unknown): value is Fields => !!value && typeof value === "object" && !Array.isArray(value);
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
type Part = { hash: string; uses: string[] };
export type ApiManifest = {
  operations: Record<string, Part>;
  components: Record<string, Part>;
  sections: Record<string, string>;
};
const verbs = new Set<string>(HTTP_METHODS.map(m => m.toLowerCase()));
const escape = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");

// Keep the original separate. The comparison reads only hashes, method/path pairs and reference edges.
// Each shared component is indexed once, even when many operations use it.
function part(data: unknown, swagger: boolean): Part {
  const uses = new Set<string>();
  function walk(v: unknown) {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!object(v)) return;
    if (typeof v.$ref === "string" && v.$ref.startsWith("#/")) {
      const ref = decodeURIComponent(v.$ref);
      if (ref.includes("\0")) throw Error();
      const keys = ref.split("/");
      uses.add(keys.slice(0, keys[1] === "components" ? 4 : 3).join("/"));
    }
    if (Array.isArray(v.security)) for (const entry of v.security) {
      if (object(entry)) for (const key of Object.keys(entry)) {
        uses.add((swagger ? "#/securityDefinitions/" : "#/components/securitySchemes/") + escape(key));
      }
    }
    for (const x of Object.values(v)) walk(x);
  }
  walk(data);
  return { hash: digest(canonical(data)), uses: [...uses] };
}

function manifest(doc: Fields, paths: Fields): ApiManifest {
  const swagger = doc.swagger === "2.0";
  const components: ApiManifest["components"] = {};
  const operations: ApiManifest["operations"] = {};
  const sections: ApiManifest["sections"] = {};
  const group = (prefix: string, list: unknown) => {
    if (object(list)) for (const [name, value] of Object.entries(list)) components[prefix + escape(name)] = part(value, swagger);
  };
  if (object(doc.components)) for (const [type, list] of Object.entries(doc.components)) group("#/components/" + escape(type) + "/", list);
  if (swagger) for (const type of ["definitions", "parameters", "responses", "securityDefinitions"]) group("#/" + type + "/", doc[type]);
  for (const key of ["info", "components", "servers", "security", "tags", "webhooks", "definitions", "parameters", "responses", "securityDefinitions", "host", "basePath", "schemes", "consumes", "produces"]) {
    if (doc[key] !== undefined) sections[key] = digest(canonical(doc[key]));
  }
  const inherited = swagger ? ["security", "schemes", "consumes", "produces", "host", "basePath"] : ["security", "servers"];
  for (const key of inherited) if (doc[key] !== undefined) components["root/" + key] = part({ [key]: doc[key] }, swagger);

  for (const [path, value] of Object.entries(paths)) {
    if (path.startsWith("x-")) continue;
    if (!object(value) || !/^\/(?!\/)[^?#\s\\\u0000-\u001f]*$/.test(path) || path.length > 1000) throw Error();
    let item = value;
    if (typeof item.$ref === "string") {
      // A referenced Path Item defines the verbs themselves. Never guess if it cannot be read.
      const ref = decodeURIComponent(item.$ref);
      const key = ref.slice("#/components/pathItems/".length).replaceAll("~1", "/").replaceAll("~0", "~");
      const shared = object(doc.components) && object(doc.components.pathItems) && doc.components.pathItems[key];
      if (!ref.startsWith("#/components/pathItems/") || !object(shared) || shared.$ref) throw Error();
      item = { ...shared, ...item };
    }
    const common = Object.fromEntries(Object.entries(item).filter(([key]) => !verbs.has(key)));
    const base = part(common, swagger);
    for (const [method, operation] of Object.entries(item)) {
      if (!verbs.has(method)) continue;
      if (!object(operation)) throw Error();
      const local = part(operation, swagger);
      const uses = [...local.uses, ...base.uses];
      for (const key of inherited) if (!(key in operation) && !(key in item)) uses.push("root/" + key);
      operations[method.toUpperCase() + " " + path] = { hash: digest(base.hash + local.hash), uses };
    }
  }
  return { operations, components, sections };
}

export function inspectOpenApi(original: string) {
  const bytes = Buffer.byteLength(original);
  if (bytes > OPENAPI_BYTES || !original.isWellFormed() || original.includes("\0")) return;
  try {
    const text = original.replace(/^\uFEFF/, "");
    let format = "json";
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch {
      format = "yaml";
      const yaml = parseDocument(text, { prettyErrors: false, resolveKnownTags: false, schema: "core" });
      if (yaml.errors.length || yaml.warnings.length) return;
      doc = yaml.toJS({ maxAliasCount: 0 });
    }
    let remaining = 300_000;
    function check(v: unknown, depth: number): void {
      if (depth > 64 || --remaining < 0) throw Error();
      if (typeof v === "number" && !Number.isFinite(v)) throw Error();
      if (typeof v === "string" && (!v.isWellFormed() || v.includes("\0"))) throw Error();
      if (v && typeof v === "object") for (const [key, child] of Object.entries(v)) {
        if (!key.isWellFormed() || key.includes("\0")) throw Error();
        check(child, depth + 1);
      }
    }
    if (!object(doc) || !object(doc.info) || !object(doc.paths) ||
      !(doc.swagger === "2.0" || (typeof doc.openapi === "string" && /^3\.\d+\.\d+/.test(doc.openapi)))) return;
    check(doc, 0);
    const index = manifest(doc, doc.paths);
    return { manifest: index, format, bytes, digest: digest(original), routes: Object.keys(index.operations).length };
  } catch {
    // Syntax errors can quote the supplied document. Never send them to a log or a caller.
    return;
  }
}

// Walk the reverse graph once. This covers recursive models and indirect references without
// expanding them per operation. A removed edge changes the hash of its containing object.
function affected(a: ApiManifest, b: ApiManifest) {
  const reverse = new Map<string, Set<string>>();
  const changed = new Set<string>();
  for (const key of new Set([...Object.keys(a.components), ...Object.keys(b.components)])) {
    if (a.components[key]?.hash !== b.components[key]?.hash) changed.add(key);
    for (const ref of b.components[key]?.uses ?? []) {
      if (!reverse.has(ref)) reverse.set(ref, new Set());
      reverse.get(ref)!.add(key);
    }
  }
  for (const key of changed) for (const parent of reverse.get(key) ?? []) changed.add(parent);
  return changed;
}

type Kind = "added" | "removed" | "changed";
export function compareApis(a: ApiManifest, b: ApiManifest, q: { page: number; kind?: Kind; path?: string; method?: string }) {
  const touched = affected(a, b);
  const counts = { added: 0, removed: 0, changed: 0 };
  const changes: { method: string; path: string; kind: Kind; indirect: boolean }[] = [];
  const per = 25, start = (q.page - 1) * per;
  let total = 0;
  for (const key of [...new Set([...Object.keys(a.operations), ...Object.keys(b.operations)])].sort()) {
    const left = a.operations[key], right = b.operations[key];
    const indirect = !!left && !!right && left.hash === right.hash;
    if (indirect && !right.uses.some(ref => touched.has(ref))) continue;
    const [method, path] = key.split(" ") as [string, string];
    if ((q.path && q.path !== path) || (q.method && method !== q.method)) continue;
    const kind = !left ? "added" : !right ? "removed" : "changed";
    counts[kind]++;
    if (q.kind && q.kind !== kind) continue;
    if (total++ >= start && changes.length < per) changes.push({ method, path, kind, indirect });
  }
  const sections = [...new Set([...Object.keys(a.sections), ...Object.keys(b.sections)])].filter(k => a.sections[k] !== b.sections[k]).sort();
  return { changes, counts, sections, total, per, page: q.page, nextPage: start + per < total ? q.page + 1 : null };
}
