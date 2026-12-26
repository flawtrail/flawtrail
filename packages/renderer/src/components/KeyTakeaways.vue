<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { str } from "./util";
import { takeaways } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const items = computed(() => takeaways(props.values));
</script>

<template>
  <aside class="sk-c-takeaways">
    <div class="sk-c-block-title">{{ str(values.title) || ctx.t("keyTakeaways") }}</div>
    <ol>
      <li v-for="(t, i) in items" :key="i">{{ t }}</li>
    </ol>
  </aside>
</template>
