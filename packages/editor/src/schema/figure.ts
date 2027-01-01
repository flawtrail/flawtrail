import { Node, mergeAttributes } from "@tiptap/core";

// A figure: one image with an optional numbered caption. Atomic in the
// editor (the node view edits caption, width and alignment), so a figure is
// never split across pages and its caption always travels with it.

export interface FigureAttrs {
  pluginSource?: string | null;
  assetId: string | null;
  src: string | null;
  caption: string;
  alt: string;
  /** Percent of the text column, 10–100. */
  width: number;
  align: "left" | "center" | "right";
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    figure: {
      insertFigure: (attrs: Partial<FigureAttrs>) => ReturnType;
      updateFigure: (attrs: Partial<FigureAttrs>) => ReturnType;
    };
  }
}

/** Copied from a page that shows the light copy of a picture, it is still about the picture itself. */
const source = (img: Element) => img.getAttribute("src")?.replace(/(\/api\/assets\/[\w-]+)\?w=\d+$/, "$1") ?? null;

export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      assetId: { default: null },
      pluginSource: { default: null, rendered: false },
      src: { default: null },
      caption: { default: "" },
      alt: { default: "" },
      width: { default: 100 },
      align: { default: "center" },
    };
  },

  parseHTML() {
    return [
      {
        tag: "figure",
        getAttrs: (el) => {
          const img = (el as HTMLElement).querySelector("img");
          if (!img) return false;
          return {
            src: source(img),
            alt: img.getAttribute("alt") ?? "",
            caption: (el as HTMLElement).querySelector("figcaption")?.textContent ?? "",
          };
        },
      },
      { tag: "img[src]", getAttrs: (el) => ({ src: source(el as HTMLElement), alt: (el as HTMLElement).getAttribute("alt") ?? "" }) },
    ];
  },

  renderHTML({ HTMLAttributes, node }) {
    const src = node.attrs.assetId ? `/api/assets/${node.attrs.assetId}` : node.attrs.src;
    return [
      "figure",
      mergeAttributes({ class: "sk-figure", "data-align": node.attrs.align, style: `width:${Math.min(100, Math.max(10, Number(node.attrs.width) || 100))}%` }),
      ["img", { src, alt: HTMLAttributes.alt ?? "" }],
      ["figcaption", {}, node.attrs.caption ?? ""],
    ];
  },

  addCommands() {
    return {
      insertFigure:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs }),
      updateFigure:
        (attrs) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, attrs),
    };
  },
});
