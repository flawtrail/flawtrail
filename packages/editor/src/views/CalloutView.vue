<script setup lang="ts">
import { computed } from "vue";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { Icon, Menu } from "@flawtrail/ui";
import type { MenuEntry } from "@flawtrail/ui";
import { CALLOUT_TONES } from "../schema/callout";

const props = defineProps(nodeViewProps);

const META: Record<string, { label: string; icon: string }> = {
  info: { label: "Information", icon: "info" },
  note: { label: "Note", icon: "pen-line" },
  success: { label: "Success", icon: "circle-check" },
  warning: { label: "Warning", icon: "triangle-alert" },
  danger: { label: "Critical", icon: "octagon-alert" },
};
const tone = computed(() => String(props.node.attrs.tone ?? "info"));
const items = computed<MenuEntry[]>(() => [
  ...CALLOUT_TONES.map((t) => ({ label: META[t]!.label, icon: META[t]!.icon, checked: t === tone.value, onSelect: () => props.updateAttributes({ tone: t }) })),
  { separator: true },
  {
    label: "Remove callout",
    icon: "x",
    onSelect: () => {
      if (typeof props.getPos !== "function") return;
      const pos = props.getPos();
      if (typeof pos !== "number") return;
      props.editor.chain().setTextSelection(pos + 2).lift("callout").run();
    },
  },
]);
</script>

<template>
  <NodeViewWrapper class="sk-callout sk-ed-callout" :data-tone="tone">
    <div v-if="editor.isEditable" class="sk-ed-gutter-btn" contenteditable="false">
      <Menu :items="items" placement="bottom-start">
        <button type="button" class="sk-ed-tb" :aria-label="`Callout: ${META[tone]?.label}`">
          <Icon :name="META[tone]?.icon ?? 'info'" :size="14" />
        </button>
      </Menu>
    </div>
    <NodeViewContent />
  </NodeViewWrapper>
</template>
