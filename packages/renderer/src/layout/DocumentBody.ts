import { computed, defineComponent, h, type PropType } from "vue";
import { docOutline, type DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { renderDocument } from "../nodes/render";

/** The document body as one .sk-prose flow. */
export default defineComponent({
  name: "DocumentBody",
  props: {
    doc: { type: Object as PropType<DocNode | null>, default: null },
    ctx: { type: Object as PropType<RenderContext>, required: true },
    idAttr: { type: String as PropType<"id" | "data-hid">, default: "id" },
  },
  setup(props) {
    const outline = computed(() => docOutline(props.doc, 6));
    return () =>
      h(
        "div",
        { class: "sk-prose" },
        renderDocument(props.doc, {
          ctx: props.ctx,
          outline: outline.value,
          numbered: props.ctx.tokens.typography.numberedHeadings,
          idAttr: props.idAttr,
        }),
      );
  },
});
