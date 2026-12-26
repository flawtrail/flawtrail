import { defineComponent, type PropType } from "vue";
import type { DocNode } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { renderBlocks } from "./render";

/**
 * Nested document content rendered in place, without a wrapper element, so
 * the blocks are direct children of the component around them and the
 * paginator can split between them.
 */
export default defineComponent({
  name: "SkBlocks",
  props: {
    doc: { type: Object as PropType<DocNode | null>, default: null },
    ctx: { type: Object as PropType<RenderContext>, required: true },
  },
  setup(props) {
    return () => renderBlocks(props.doc, props.ctx);
  },
});
