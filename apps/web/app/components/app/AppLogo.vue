<script setup lang="ts">
import { ProductMark } from "@flawtrail/ui";

// Whose installation this is: the organisation's logo when it has one, else
// a mark and the name it goes by here. A logo without one for dark backgrounds
// gets a light plate there.
const props = defineProps<{ large?: boolean }>();
const { brand, title } = useBrand();
const size = computed(() => (props.large ? "max-h-14 max-w-[280px]" : "max-h-9 max-w-[180px]"));
/** A long name takes two smaller lines. */
const long = computed(() => title.value.length > 11);
const text = computed(() => (props.large ? (long.value ? "text-2xl" : "text-[1.875rem]") : long.value ? "text-md tracking-[-0.03em]" : "text-[1.4375rem]"));
</script>

<template>
  <span class="flex min-w-0 items-center gap-2">
    <template v-if="brand.logo || brand.logoDark">
      <img :src="logoUrl(brand.logo ?? brand.logoDark!)" :alt="brand.name || title" :class="['min-w-0 object-contain object-left', size, brand.logoDark ? 'dark:hidden' : 'dark:rounded-md dark:bg-white dark:p-1']" />
      <img v-if="brand.logoDark" :src="logoUrl(brand.logoDark)" :alt="brand.name || title" :class="['hidden min-w-0 object-contain object-left dark:block', size]" />
    </template>
    <template v-else>
      <!-- On a coloured menu the mark may have the very colour behind it. -->
      <img v-if="brand.icon" :src="logoUrl(brand.icon)" alt="" :class="['shrink-0 object-contain [.sk-menu-colour_&]:rounded-md [.sk-menu-colour_&]:bg-white [.sk-menu-colour_&]:p-1', large ? 'size-10' : 'size-[33px]']" />
      <ProductMark v-else :size="large ? 44 : 34" :drawn="large" class="-ml-1" />
      <span :class="['line-clamp-2 font-display font-extrabold leading-tight tracking-[-0.055em] text-ink', text]">{{ title }}</span>
    </template>
  </span>
</template>
