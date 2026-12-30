<script setup lang="ts">
import { Dialog, Select } from "@flawtrail/ui";

// Two screenshots of the same asset, side by side: the older one to the left.
const props = defineProps<{ images: AssetImage[] }>();
const pair = defineModel<{ left: string; right: string } | null>({ required: true });
const options = computed(() => props.images.map((i) => ({ value: i.id, label: `${imageName(i)}, ${exactTime(imageAt(i))}` })));
const sides = computed(() => (["left", "right"] as const).map((side) => ({ side, image: props.images.find((i) => i.id === pair.value?.[side]) ?? null })));
const choose = (side: "left" | "right", id: string) => (pair.value = { ...pair.value!, [side]: id });
</script>

<template>
  <Dialog :open="!!pair" size="2xl" :title="$t('inventory.images.compareTitle')" body-class="p-0" @update:open="(o) => !o && (pair = null)">
    <div class="grid border-t border-line md:grid-cols-2 md:divide-x md:divide-line">
      <figure v-for="s in sides" :key="s.side" class="flex min-w-0 flex-col gap-3 p-4">
        <Select :model-value="pair?.[s.side]" :aria-label="$t(s.side === 'left' ? 'inventory.images.first' : 'inventory.images.second')" :options="options" @update:model-value="(id) => id && choose(s.side, id as string)" />
        <div v-if="s.image" class="sk-scroll max-h-[34dvh] overflow-auto rounded-md border border-line bg-sunken md:max-h-[62dvh]">
          <img :src="assetImageUrl(s.image, { light: true })" :alt="imageName(s.image)" :width="s.image.width ?? undefined" :height="s.image.height ?? undefined" class="h-auto w-full" />
        </div>
        <figcaption v-if="s.image" class="flex flex-wrap gap-x-3 text-xs text-muted"><span v-if="imagePlace(s.image)" class="font-mono">{{ imagePlace(s.image) }}</span><span>{{ $t(s.image.capturedAt ? "inventory.images.capturedAt" : "inventory.images.addedAt", { when: exactTime(imageAt(s.image)) }) }}</span></figcaption>
      </figure>
    </div>
  </Dialog>
</template>
