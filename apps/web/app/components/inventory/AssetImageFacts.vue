<script setup lang="ts">
import { fileSize } from "@flawtrail/core";

// Everything that is known about a screenshot: when it was taken and when it came are two things.
const props = defineProps<{ image: AssetImage }>();
const size = computed(() => [props.image.width && props.image.height ? `${props.image.width} × ${props.image.height}` : "", fileSize(props.image.size)].filter(Boolean).join(", "));
</script>

<template>
  <dl class="flex flex-col gap-1 text-sm">
    <InventoryFact :label="$t('inventory.images.captured')"><time v-if="image.capturedAt" :datetime="image.capturedAt">{{ exactTime(image.capturedAt) }}</time><span v-else class="text-muted">{{ $t("inventory.images.nobodySaid") }}</span></InventoryFact>
    <InventoryFact :label="$t('inventory.images.addedOn')"><span class="flex flex-wrap items-center gap-x-3"><time :datetime="image.addedAt">{{ exactTime(image.addedAt) }}</time><PersonCard v-if="image.by" :person="image.by" :size="18" /><span v-else-if="image.source" class="text-muted">{{ sourceLabel(image.source) }}</span></span></InventoryFact>
    <InventoryFact v-if="imagePlace(image)" :label="$t('inventory.ports.service')"><span class="font-mono text-[0.78125rem]">{{ imagePlace(image) }}</span></InventoryFact>
    <InventoryFact v-if="image.url" :label="$t('inventory.images.url')"><span class="font-mono text-[0.78125rem]">{{ image.url }}</span></InventoryFact>
    <InventoryFact :label="$t('inventory.images.visibility')">{{ $t(image.shared ? "inventory.images.outside" : "inventory.images.team") }}</InventoryFact>
    <InventoryFact v-if="image.from" :label="$t('inventory.images.copiedFrom')"><FindingLink :finding="image.from" /></InventoryFact>
    <InventoryFact v-if="image.sentTo.length" :label="$t('inventory.images.sentTo')"><span class="flex flex-col"><FindingLink v-for="f in image.sentTo" :key="f.id + f.at" :finding="f" /></span></InventoryFact>
    <InventoryFact v-if="image.name" :label="$t('inventory.images.file')">{{ image.name }}</InventoryFact>
    <InventoryFact v-if="size" :label="$t('inventory.images.size')">{{ size }}</InventoryFact>
    <InventoryFact v-if="image.sha256" label="SHA-256"><span class="font-mono text-xs break-all">{{ image.sha256 }}</span></InventoryFact>
  </dl>
</template>
