<script setup lang="ts">
import { Badge, Icon } from "@flawtrail/ui";

// One piece of evidence, read-only: a screenshot, an HTTP exchange, tool
// output, plain text or a file.
const props = defineProps<{
  item: { id: string; kind: string; caption: string; assetId: string | null; width?: number | null; height?: number | null; request: string; response: string; body: string; internal: boolean };
}>();
const open = ref(false);
const lines = computed(() => [props.item.request, props.item.response, props.item.body].filter(Boolean).join("\n").split("\n").length);
const long = computed(() => lines.value > 18);
const { there, room } = usePictureRoom(() => props.item);
</script>

<template>
  <figure class="min-w-0 overflow-hidden rounded-md border border-line">
    <figcaption class="flex items-center gap-2 border-b border-line bg-sunken/60 px-3 py-1.5 text-xs">
      <Icon :name="item.kind === 'image' ? 'image' : item.kind === 'http' ? 'arrow-left-right' : item.kind === 'file' ? 'paperclip' : item.kind === 'note' ? 'text' : 'text-quote'" :size="13" class="text-muted" />
      <span class="min-w-0 flex-1 truncate text-ink-2">{{ item.caption || (item.kind === "http" ? "HTTP exchange" : item.kind === "image" ? "Screenshot" : item.kind === "note" ? "Plain text" : "Evidence") }}</span>
      <Badge v-if="item.internal" tone="muted" title="Only the testing team sees this">Internal</Badge>
    </figcaption>
    <a v-if="item.kind === 'image' && item.assetId" :href="findingAssetUrl(item.assetId)" target="_blank" rel="noopener" class="block bg-sunken">
      <img ref="shown" :src="lightAssetUrl(item.assetId)" :alt="item.caption || 'Screenshot'" :width="item.width ?? undefined" :height="item.height ?? undefined" :style="room" loading="lazy" class="mx-auto h-auto max-h-80 w-auto max-w-full object-contain" @load="there = true" />
    </a>
    <a v-else-if="item.kind === 'file' && item.assetId" :href="`/api/assets/${item.assetId}?download=1`" class="flex items-center gap-2 px-3 py-2.5 text-sm text-accent hover:underline">
      <Icon name="file-down" :size="15" />Download the file
    </a>
    <div v-else :class="!open && long ? 'max-h-72 overflow-hidden' : ''">
      <pre v-if="item.request" class="sk-scroll overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink"><HttpMessage :text="item.request" /></pre>
      <pre v-if="item.response" class="sk-scroll overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] border-t border-line px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink-2"><HttpMessage :text="item.response" /></pre>
      <p v-if="item.kind === 'note'" class="whitespace-pre-wrap px-3 py-2 text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">{{ item.body }}</p>
      <pre v-else-if="item.body" class="sk-scroll overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-ink">{{ item.body }}</pre>
    </div>
    <button v-if="long && !open && item.kind !== 'image'" type="button" class="block w-full border-t border-line bg-sunken/60 py-1.5 text-xs font-medium text-muted hover:text-ink" @click="open = true">Show all {{ lines }} lines</button>
  </figure>
</template>
