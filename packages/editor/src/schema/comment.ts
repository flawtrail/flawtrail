import { Mark, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    comment: {
      setComment: (threadId: string) => ReturnType;
      unsetComment: (threadId: string) => ReturnType;
    };
  }
}

/** Anchors a review thread to a range of text. Never printed. */
export const Comment = Mark.create({
  name: "comment",
  inclusive: false,
  excludes: "",

  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (el) => (el as HTMLElement).getAttribute("data-thread"),
        renderHTML: (a) => ({ "data-thread": a.threadId }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-thread]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ class: "sk-comment" }, HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setComment:
        (threadId) =>
        ({ commands }) =>
          commands.setMark(this.name, { threadId }),
      unsetComment:
        (threadId) =>
        ({ tr, state, dispatch }) => {
          const type = state.schema.marks.comment!;
          state.doc.descendants((node, pos) => {
            const m = node.marks.find((x) => x.type === type && x.attrs.threadId === threadId);
            if (m) tr.removeMark(pos, pos + node.nodeSize, m);
          });
          if (dispatch) dispatch(tr);
          return true;
        },
    };
  },
});
