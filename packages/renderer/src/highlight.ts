import { h, type VNodeChild } from "vue";
import type { Element as HastElement, RootContent as HastNode } from "hast";
import { lowlight } from "./lowlight";

// Syntax highlighting as Vue nodes, for reports and for evidence in the app.

function toVNodes(nodes: HastNode[]): VNodeChild[] {
  return nodes.map((n) => {
    if (n.type === "text") return n.value;
    if (n.type === "element") {
      const el = n as HastElement;
      const cls = el.properties?.className;
      return h(el.tagName, { class: Array.isArray(cls) ? cls.join(" ") : (cls as string | undefined) }, toVNodes(el.children as HastNode[]));
    }
    return null;
  });
}

/** Long dumps stay plain: colouring them costs more than it helps. */
const MAX_CHARS = 60_000;

/** Code with its syntax coloured, as the editor does it: in its language, or else in the one it looks like. "http" is a raw request or response, "plaintext" stays as it is. */
export function highlightCode(code: string, language: string | null | undefined): VNodeChild[] {
  if (code.length > MAX_CHARS) return [code];
  try {
    return toVNodes((language && lowlight.registered(language) ? lowlight.highlight(language, code) : lowlight.highlightAuto(code)).children);
  } catch {
    return [code];
  }
}
