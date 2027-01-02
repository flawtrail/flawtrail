<script setup lang="ts">
// A small version of the screenshot that stands for an asset. It leads to all of them. As large as it will be from the
// start, so that nothing moves while they load.
defineProps<{ asset: Pick<AssetRow, "id" | "key" | "image"> }>();
const emit = defineEmits<{ open: [] }>();
</script>

<template>
  <NuxtLink v-if="asset.image" :to="`/inventory/${asset.id}?tab=screenshots`" class="relative block w-20 overflow-hidden rounded-sm border border-line bg-sunken hover:border-line-strong" @click="emit('open')">
    <img :src="assetImageUrl(asset.image, { light: true })" :alt="$t('inventory.images.of', { count: asset.image.count, name: asset.key })" width="80" height="45" loading="lazy" decoding="async" class="block h-[2.8125rem] w-full object-cover object-top" />
    <span v-if="asset.image.count > 1" aria-hidden="true" class="absolute right-1 bottom-1 rounded-xs bg-black/70 px-1 text-2xs leading-4 font-medium text-white tabular-nums">{{ asset.image.count }}</span>
  </NuxtLink>
</template>
