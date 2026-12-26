<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { docInfoView } from "./views";

const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const items = computed(() => docInfoView(props.values, props.ctx));
</script>

<template>
  <dl class="sk-c-docinfo">
    <div v-for="r in items" :key="r.k">
      <dt>{{ r.k }}</dt>
      <dd>{{ r.v }}</dd>
    </div>
  </dl>
</template>
