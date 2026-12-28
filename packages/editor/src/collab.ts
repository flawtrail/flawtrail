import * as Y from "yjs";
import { getSchema } from "@tiptap/core";
import { Mark, Node as PmNode, type Schema } from "@tiptap/pm/model";
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import { EMPTY_DOC, type DocNode } from "@flawtrail/core";
import { schemaExtensions } from "./schema";

// Document JSON ⇄ Yjs, with the editor's own schema. Used by the server's
// collaboration rooms (load, persist, external writes) and by tests. No DOM.

/** The Y.XmlFragment that holds the document body. */
export const FRAGMENT = "body";

let cached: Schema | null = null;

export function documentSchema(): Schema {
  cached ??= getSchema(schemaExtensions({ history: false }));
  return cached;
}

/**
 * Parse JSON with the schema: unknown nodes or marks throw. Returns a
 * normalised copy (default attrs filled in) or the empty document.
 */
export function normalizeDocument(json: unknown): DocNode {
  if (!json || typeof json !== "object") return structuredClone(EMPTY_DOC);
  const node = PmNode.fromJSON(documentSchema(), json);
  node.check();
  return node.toJSON() as DocNode;
}

/** Marks as the schema wants them: each once, in its order, and none beside code. Markdown can say otherwise (**`x`**). */
export function tidyMarks(node: DocNode): DocNode {
  const { marks } = documentSchema();
  const set = node.marks?.reduce<readonly Mark[]>((all, m) => marks[m.type]!.create(m.attrs).addToSet(all), Mark.none);
  return { ...node, ...(set && { marks: set.map((m) => m.toJSON() as { type: string }) }), ...(node.content && { content: node.content.map(tidyMarks) }) };
}

/** Whether JSON fits the schema (for API validation). */
export function isValidDocument(json: unknown): { ok: true } | { ok: false; error: string } {
  try {
    normalizeDocument(json);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Replace the fragment's content with `json`, as one transaction tagged `origin`. */
export function writeJsonToFragment(fragment: Y.XmlFragment, json: DocNode, origin: unknown = "seed"): void {
  const doc = fragment.doc;
  if (!doc) throw new Error("fragment is not attached to a Y.Doc");
  const node = PmNode.fromJSON(documentSchema(), json);
  doc.transact(() => prosemirrorToYXmlFragment(node, fragment), origin);
}

/** The fragment's content as document JSON (the empty document when blank). */
export function fragmentToJson(fragment: Y.XmlFragment): DocNode {
  if (fragment.length === 0) return structuredClone(EMPTY_DOC);
  return yXmlFragmentToProseMirrorRootNode(fragment, documentSchema()).toJSON() as DocNode;
}

/** A new Y.Doc holding `json` (initial state for a document that never had one). */
export function jsonToYDoc(json: DocNode): Y.Doc {
  const doc = new Y.Doc();
  writeJsonToFragment(doc.getXmlFragment(FRAGMENT), json);
  return doc;
}

/** Cheap content fingerprint (FNV-1a over the JSON). */
export function documentHash(json: DocNode): string {
  const s = JSON.stringify(json);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${s.length}:${h.toString(16)}`;
}
