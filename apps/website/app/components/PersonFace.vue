<script setup lang="ts">
import type { Contributor } from "#site/utils/contributors";

/** The picture of somebody who helped, from our own server. Their name stands beside it, or in the list below. `fill`: as large as the place it is in. */
withDefaults(defineProps<{ person: Contributor; size?: number; fill?: boolean; lazy?: boolean }>(), { size: 48 });
</script>

<template>
  <SizedImage v-if="person.picture" :src="`/pictures/contributors/${person.picture}`" alt="" :width="size" :height="size" :dots="FACE" :most="size * 3" :sizes="`${size}px`" :eager="!lazy" :class="['shrink-0 rounded-full bg-sunken object-cover', fill && 'size-full']" />
  <Avatar v-else :name="nameOf(person)" :size="size" aria-hidden="true" :class="fill && '!size-full !text-[length:var(--letters)]'" />
</template>
