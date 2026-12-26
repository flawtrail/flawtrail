import { Node } from "@tiptap/core";

// Report components inside the document: { name, props }. The props are the
// author's values only (defaults are resolved at render time), so changing a
// component's default later updates every document that never overrode it.

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    component: {
      insertComponent: (name: string, props?: Record<string, unknown>, inline?: boolean) => ReturnType;
      updateComponentProps: (props: Record<string, unknown>) => ReturnType;
    };
  }
}

const attrs = () => ({
  name: { default: "" },
  props: {
    default: {},
    parseHTML: (el: HTMLElement) => {
      try {
        return JSON.parse(el.getAttribute("data-props") ?? "{}");
      } catch {
        return {};
      }
    },
    renderHTML: (a: Record<string, unknown>) => ({ "data-props": JSON.stringify(a.props ?? {}) }),
  },
});

export const ComponentBlock = Node.create({
  name: "componentBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes: attrs,

  parseHTML() {
    return [{ tag: "div[data-component]", getAttrs: (el) => ({ name: (el as HTMLElement).getAttribute("data-component") }) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["div", { "data-component": node.attrs.name, "data-props": HTMLAttributes["data-props"] }];
  },

  addCommands() {
    return {
      insertComponent:
        (name, props = {}, inline = false) =>
        ({ commands }) =>
          commands.insertContent({ type: inline ? "componentInline" : "componentBlock", attrs: { name, props } }),
      updateComponentProps:
        (props) =>
        ({ state, tr, dispatch }) => {
          const { from } = state.selection;
          const node = state.doc.nodeAt(from);
          if (!node || (node.type.name !== "componentBlock" && node.type.name !== "componentInline")) return false;
          if (dispatch) tr.setNodeMarkup(from, undefined, { ...node.attrs, props });
          return true;
        },
    };
  },
});

export const ComponentInline = Node.create({
  name: "componentInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes: attrs,

  parseHTML() {
    return [{ tag: "span[data-component]", getAttrs: (el) => ({ name: (el as HTMLElement).getAttribute("data-component") }) }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["span", { "data-component": node.attrs.name, "data-props": HTMLAttributes["data-props"] }];
  },
});
