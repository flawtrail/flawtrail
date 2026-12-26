<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// A plugin as a whole, where it is listed or introduced: its own drawing just as
// it is, or its Lucide icon on a tile of the same shape. The drawing is somebody
// else's SVG, so it is only ever an <img>, where nothing in it can run.
withDefaults(defineProps<{ plugin: { icon: string; iconImage: string }; size?: number }>(), { size: 40 });
</script>

<template>
  <img v-if="plugin.iconImage" :src="plugin.iconImage" alt="" :width="size" :height="size" class="shrink-0" />
  <span v-else :style="{ width: `${size}px`, height: `${size}px` }" class="grid shrink-0 place-items-center rounded-[23%] bg-sunken text-muted"><Icon :name="plugin.icon" :size="size / 2" /></span>
</template>
