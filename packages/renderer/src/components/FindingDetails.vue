<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { findingDetailsView } from "./views";

// Stands in for every finding written out in full. composeReport() expands
// it into one heading and one `finding` block per finding, so this only shows
// where the block isn't expanded: the section editor and its preview.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const list = computed(() => findingDetailsView(props.values, props.ctx));
</script>

<template>
  <div class="sk-c-finding-details">
    <p class="sk-c-empty">{{ ctx.t("findingDetailsHere") }}</p>
    <ol v-if="list.length" class="sk-c-finding-details-list">
      <li v-for="f in list" :key="f.id"><span class="sk-c-ref">{{ f.ref }}</span> {{ f.title }}</li>
    </ol>
  </div>
</template>
