import { highlightCode } from "@flawtrail/renderer";

/** A raw HTTP request or response with its syntax coloured, for inside a <pre>. */
export default defineComponent({
  props: { text: { type: String, required: true } },
  setup: (props) => () => h("code", { class: "hljs" }, highlightCode(props.text, "http")),
});
