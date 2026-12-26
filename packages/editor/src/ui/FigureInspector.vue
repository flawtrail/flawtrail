<script setup lang="ts">
import { computed } from "vue";
import type { Editor } from "@tiptap/core";
import { Segmented, Slider, TextArea, TextField } from "@flawtrail/ui";
import { setNodeAttrs, type SelectedNode } from "../selection";

const props = defineProps<{ editor: Editor; node: SelectedNode }>();
const a = computed(() => props.node.attrs as { caption: string; alt: string; width: number; align: string });
const set = (patch: Record<string, unknown>) => setNodeAttrs(props.editor, props.node.pos, patch);
</script>

<template>
  <div class="flex flex-col gap-4 px-4 py-4">
    <TextArea label="Caption" :rows="2" :model-value="a.caption" placeholder="Shown under the image, numbered" @update:model-value="set({ caption: $event })" />
    <TextField label="Alternative text" size="sm" help="Describes the image for screen readers." :model-value="a.alt" @update:model-value="set({ alt: $event })" />
    <Slider label="Width" :min="15" :max="100" :step="1" :format="(v) => `${v} %`" :model-value="a.width" @update:model-value="set({ width: $event })" />
    <div class="flex flex-col gap-1.5">
      <span class="sk-label">Alignment</span>
      <Segmented
        size="sm"
        full
        :options="[
          { label: 'Left', value: 'left', icon: 'align-left' },
          { label: 'Centre', value: 'center', icon: 'align-center' },
          { label: 'Right', value: 'right', icon: 'align-right' },
        ]"
        :model-value="a.align"
        @update:model-value="set({ align: $event })"
      />
    </div>
  </div>
</template>
