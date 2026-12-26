<script setup lang="ts">
import { h, type VNodeChild } from "vue";
import type { DocNode } from "@flawtrail/core";

// A read-only rendering of a finding's rich text for previews (triage, lists):
// paragraphs, headings, lists, quotes, tables and code, in the app's own type.
// The editor and the printed report render the full document elsewhere.
//
// With `images`, where to find each picture by its path, it is a page to read
// (a plugin's README): with real headings, under the page's own, and pictures.
const props = defineProps<{ doc: DocNode | null | undefined; empty?: string; images?: Record<string, string> }>();
const emit = defineEmits<{ picture: [p: { src: string; alt: string }] }>();
const HEADING = ["text-lg", "text-md", "text-sm"];
const attr = (n: DocNode, name: string) => String(n.attrs?.[name] ?? "");
/** Only one of the pictures that came along. Nothing is fetched from an address in the text. */
const picture = (path: string) => (props.images && Object.hasOwn(props.images, path.replace(/^\.\//, "")) ? props.images[path.replace(/^\.\//, "")] : undefined);

const hasText = computed(() => {
  const walk = (n: DocNode | null | undefined): boolean => !!n && (!!n.text?.trim() || (n.content ?? []).some(walk) || ["image", "figure", "component"].includes(n.type));
  return walk(props.doc);
});

function text(n: DocNode): VNodeChild {
  let out: VNodeChild = n.text ?? "";
  for (const m of n.marks ?? []) {
    if (m.type === "bold") out = h("strong", { class: "font-semibold text-ink" }, out);
    else if (m.type === "italic") out = h("em", out);
    else if (m.type === "code") out = h("code", { class: "rounded-xs bg-sunken px-1 py-px font-mono text-[0.75rem] text-ink" }, out);
    else if (m.type === "strike") out = h("s", out);
    else if (m.type === "link" && typeof m.attrs?.href === "string" && /^https?:\/\//.test(m.attrs.href)) out = h("a", { href: m.attrs.href, target: "_blank", rel: "noopener noreferrer", title: m.attrs.href, class: "text-accent underline underline-offset-2" }, out);
  }
  return out;
}

function node(n: DocNode, i: number): VNodeChild {
  const kids = () => (n.content ?? []).map(node);
  switch (n.type) {
    case "text":
      return text(n);
    case "paragraph":
      return h("p", { key: i }, kids());
    case "heading":
      if (props.images) {
        const level = Math.max(2, Number(n.attrs?.level) || 2);
        return h(`h${Math.min(level + 1, 6)}`, { key: i, class: ["pt-3 font-semibold text-ink first:pt-0", HEADING[level - 2] ?? "text-sm"] }, kids());
      }
      return h("p", { key: i, class: "font-semibold text-ink" }, kids());
    case "bulletList":
      return h("ul", { key: i, class: "list-disc space-y-1 pl-5" }, kids());
    case "orderedList":
      return h("ol", { key: i, start: Number(n.attrs?.start) || 1, class: "list-decimal space-y-1 pl-5" }, kids());
    case "listItem":
      return h("li", { key: i, class: "space-y-1" }, kids());
    case "blockquote":
      return h("blockquote", { key: i, class: "border-l-2 border-line-strong pl-3 text-muted" }, kids());
    case "codeBlock":
      return h("pre", { key: i, class: "sk-scroll overflow-x-auto rounded-md bg-sunken px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink" }, (n.content ?? []).map((c) => c.text ?? "").join(""));
    case "hardBreak":
      return h("br", { key: i });
    case "horizontalRule":
      return h("hr", { key: i, class: "border-line" });
    case "table":
      return h("div", { key: i, class: "sk-scroll overflow-x-auto" }, h("table", { class: "w-full text-left text-[0.8125rem]" }, h("tbody", kids())));
    case "tableRow":
      return h("tr", { key: i }, kids());
    case "tableHeader":
      return h("th", { key: i, scope: "col", class: "min-w-24 border-b border-line-strong py-1.5 pr-4 align-bottom font-semibold text-ink" }, kids());
    case "tableCell":
      return h("td", { key: i, class: "min-w-24 border-b border-line py-1.5 pr-4 align-top" }, kids());
    case "figure":
      return h("p", { key: i, class: "text-xs text-muted" }, attr(n, "caption") ? `[Picture: ${attr(n, "caption")}]` : "[Picture]");
    case "image": {
      const alt = attr(n, "alt");
      const src = picture(attr(n, "src"));
      if (!src) return h("p", { key: i, class: "text-xs text-muted" }, props.images && alt ? `[Picture that isn't in the plugin: ${alt}]` : "[Image]");
      return h("figure", { key: i, class: "py-1" }, [
        h("button", { type: "button", class: "block max-w-full cursor-zoom-in overflow-hidden rounded-lg border border-line", "aria-label": `Enlarge: ${alt || "picture"}`, onClick: () => emit("picture", { src, alt }) }, h("img", { src, alt, loading: "lazy", class: "block max-h-[36rem] max-w-full" })),
        attr(n, "caption") && h("figcaption", { class: "mt-1.5 text-xs text-muted" }, attr(n, "caption")),
      ]);
    }
    default:
      return n.content ? h("div", { key: i }, kids()) : null;
  }
}

const Body = () => (hasText.value ? h("div", { class: "space-y-2.5 text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]" }, (props.doc?.content ?? []).map(node)) : h("p", { class: "text-sm text-faint" }, props.empty ?? "Nothing written yet."));
</script>

<template>
  <Body />
</template>
