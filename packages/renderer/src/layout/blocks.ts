import { h, nextTick, render, type AppContext } from "vue";
import { docOutline, type DocNode, type OutlineItem } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { renderDocument } from "../nodes/render";
import { hash, inside } from "../trace";

/** One top-level block of a document, as the paginator takes it. */
function DocumentBlock({ node, heading, ctx }: { node: DocNode; heading?: OutlineItem; ctx: RenderContext }) {
  const doc: DocNode = { type: "doc", content: [node] };
  return renderDocument(doc, { ctx, outline: heading ? [{ ...heading, index: 0 }] : [], numbered: ctx.tokens.typography.numberedHeadings, idAttr: "data-hid" });
}

/**
 * The blocks of a document, each rendered when it is asked for. One that says
 * the same as before is still there, wherever it has moved to.
 */
export class DocumentBlocks {
  private made = new Map<string, { box: HTMLElement; ctx: RenderContext | null }>();
  private asked = new Set<string>();
  private keys: string[] = [];
  private nodes: DocNode[] = [];
  private headings: (OutlineItem | undefined)[] = [];

  constructor(private readonly app: AppContext | null) {}

  /** What is asked for from now on. */
  open(doc: DocNode | null) {
    const outline = docOutline(doc, 6);
    let n = 0;
    this.asked.clear();
    this.nodes = doc?.content ?? [];
    this.headings = this.nodes.map((node) => (node.type === "heading" ? outline[n++] : undefined));
    this.keys = this.nodes.map((node, i) => JSON.stringify([node, this.headings[i]?.id, this.headings[i]?.number]));
  }

  async get(at: number, ctx: RenderContext): Promise<HTMLElement | null> {
    const key = this.keys[at];
    if (key === undefined) return null;
    this.asked.add(key);
    let block = this.made.get(key);
    if (!block) this.made.set(key, (block = { box: document.createElement("div"), ctx: null }));
    if (block.ctx !== ctx) {
      const id = ctx.trace ? hash(key) : undefined;
      const node = h(DocumentBlock, { node: this.nodes[at]!, heading: this.headings[at], ctx: inside(ctx, id) });
      node.appContext = this.app;
      render(node, block.box);
      block.ctx = ctx;
      // A component that fails says so in its place, a moment later.
      await nextTick();
      if (id && !block.box.firstElementChild?.hasAttribute("data-trace")) block.box.firstElementChild?.setAttribute("data-trace", id);
    }
    return block.box.firstElementChild as HTMLElement | null;
  }

  /** Lets go of the blocks nobody asked for since open(). */
  tidy() {
    for (const [key, { box }] of this.made) {
      if (this.asked.has(key)) continue;
      render(null, box);
      this.made.delete(key);
    }
  }

  clear() {
    this.asked.clear();
    this.tidy();
  }
}
