<script setup lang="ts">
import Link from "#app/components/nuxt-link";
import { EXHIBIT } from "#site/demo/exhibit";

// In place of Nuxt's own (see nuxt.config.ts). Inside something we show of the app,
// links look like links but lead nowhere: those pages aren't on the website.
defineOptions({ inheritAttrs: false });
const exhibit = inject(EXHIBIT, false);
</script>

<template>
  <span v-if="exhibit" :class="$attrs.class"><slot /></span>
  <Link v-else v-bind="$attrs"><slot /></Link>
</template>
