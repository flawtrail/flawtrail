<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { str } from "./util";
import { revisionsView } from "./views";

// The report's versions: the ones issued (from the render context), or rows
// entered by hand.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const entries = computed(() => revisionsView(props.values, props.ctx));
</script>

<template>
  <div class="sk-c-revisions">
    <div class="sk-c-block-title">{{ str(values.title) || ctx.t("revisionHistory") }}</div>
    <table class="sk-c-table">
      <thead>
        <tr>
          <th style="width: 14%">{{ ctx.t("version") }}</th>
          <th style="width: 18%">{{ ctx.t("date") }}</th>
          <th style="width: 22%">{{ ctx.t("author") }}</th>
          <th>{{ ctx.t("changes") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(e, i) in entries" :key="i">
          <td class="sk-c-num">{{ e.version }}</td>
          <td class="sk-c-num">{{ e.date }}</td>
          <td>{{ e.author }}</td>
          <td>{{ e.changes }}</td>
        </tr>
        <tr v-if="!entries.length">
          <td colspan="4" class="sk-c-empty">{{ ctx.t("noData") }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
