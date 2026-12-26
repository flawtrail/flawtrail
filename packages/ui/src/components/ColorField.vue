<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ColorPicker, parseColor } from "@ark-ui/vue/color-picker";
import { Pipette } from "@lucide/vue";

const props = withDefaults(defineProps<{ label?: string; swatches?: string[]; help?: string; compact?: boolean }>(), { swatches: () => [] });
const model = defineModel<string>({ default: "#000000" });

function safeParse(v: string) {
  try {
    return parseColor(v || "#000000");
  } catch {
    return parseColor("#000000");
  }
}
const color = computed(() => safeParse(model.value));
const text = ref(model.value);
watch(model, (v) => (text.value = v));
function commitText() {
  const v = text.value.trim();
  const hex = v.startsWith("#") ? v : `#${v}`;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) model.value = hex.toLowerCase();
  else text.value = model.value;
}
function onChange(c: { toString: (f: "hex") => string }) {
  model.value = c.toString("hex").toLowerCase();
}
</script>

<template>
  <ColorPicker.Root :model-value="color" format="rgba" :positioning="{ placement: 'bottom-start', gutter: 6 }" lazy-mount unmount-on-exit @update:model-value="onChange">
    <div :class="compact ? 'flex items-center gap-2' : 'flex flex-col gap-1.5'">
      <ColorPicker.Label v-if="label" class="sk-label">{{ label }}</ColorPicker.Label>
      <ColorPicker.Control class="sk-input flex items-center gap-2 !pl-1">
        <ColorPicker.Trigger class="size-6 shrink-0 overflow-hidden rounded-xs ring-1 ring-inset ring-black/10" :aria-label="`Pick ${label ?? 'colour'}`">
          <ColorPicker.ValueSwatch class="block size-full" />
        </ColorPicker.Trigger>
        <input
          v-model="text"
          class="h-full min-w-0 flex-1 bg-transparent font-mono text-xs uppercase outline-none"
          spellcheck="false"
          :aria-label="`${label ?? 'Colour'} hex value`"
          @blur="commitText"
          @keydown.enter.prevent="commitText"
        />
      </ColorPicker.Control>
      <p v-if="help" class="sk-help">{{ help }}</p>
    </div>
    <Teleport to="body">
      <ColorPicker.Positioner>
        <ColorPicker.Content class="sk-float sk-pop z-[75] flex w-60 flex-col gap-3 p-3 outline-none">
          <ColorPicker.Area class="relative h-36 overflow-hidden rounded-md">
            <ColorPicker.AreaBackground class="size-full" />
            <ColorPicker.AreaThumb class="size-3.5 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.3)]" />
          </ColorPicker.Area>
          <div class="flex items-center gap-2">
            <ColorPicker.EyeDropperTrigger class="grid size-7 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink" aria-label="Pick from screen">
              <Pipette :size="15" />
            </ColorPicker.EyeDropperTrigger>
            <ColorPicker.ChannelSlider channel="hue" class="relative h-3 flex-1">
              <ColorPicker.ChannelSliderTrack class="h-3 rounded-full" />
              <ColorPicker.ChannelSliderThumb class="size-3.5 -translate-y-px rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.3)]" />
            </ColorPicker.ChannelSlider>
          </div>
          <ColorPicker.SwatchGroup v-if="swatches.length" class="flex flex-wrap gap-1.5">
            <ColorPicker.SwatchTrigger v-for="s in swatches" :key="s" :value="s" class="size-5 overflow-hidden rounded-xs ring-1 ring-inset ring-black/10">
              <ColorPicker.Swatch :value="s" class="size-full" />
            </ColorPicker.SwatchTrigger>
          </ColorPicker.SwatchGroup>
        </ColorPicker.Content>
      </ColorPicker.Positioner>
    </Teleport>
    <ColorPicker.HiddenInput />
  </ColorPicker.Root>
</template>
