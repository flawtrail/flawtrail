<script setup lang="ts">
import { computed } from "vue";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { CODE_LANGUAGES } from "@flawtrail/renderer/lowlight";

const props = defineProps(nodeViewProps);
const lang = computed(() => String(props.node.attrs.language ?? ""));
// Pasted and imported code often names its language by an alias.
const ALIASES: Record<string, string> = { html: "xml", svg: "xml", js: "javascript", ts: "typescript", sh: "bash", shell: "bash", console: "bash", py: "python", rb: "ruby", yml: "yaml", md: "markdown", cs: "csharp", "c++": "cpp", text: "plaintext", txt: "plaintext" };
const chosen = computed(() => ALIASES[lang.value] ?? lang.value);
</script>

<template>
  <NodeViewWrapper as="pre" class="sk-ed-code" :data-language="lang || undefined">
    <select
      v-if="editor.isEditable"
      class="sk-ed-code-lang"
      contenteditable="false"
      :value="chosen"
      aria-label="Language"
      @change="updateAttributes({ language: ($event.target as HTMLSelectElement).value || null })"
    >
      <option v-for="l in CODE_LANGUAGES" :key="l.value" :value="l.value">{{ l.label }}</option>
    </select>
    <NodeViewContent as="code" :class="lang ? `hljs language-${lang}` : 'hljs'" />
  </NodeViewWrapper>
</template>
