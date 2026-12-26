<script setup lang="ts">
import type { RenderContext } from "../context";
import { str } from "./util";

defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
</script>

<template>
  <figure class="sk-c-quote">
    <blockquote>{{ str(values.text) }}</blockquote>
    <figcaption v-if="str(values.attribution)">
      <span class="sk-c-quote-name">{{ str(values.attribution) }}</span><span v-if="str(values.role)" class="sk-c-quote-role">{{ str(values.role) }}</span>
    </figcaption>
  </figure>
</template>
