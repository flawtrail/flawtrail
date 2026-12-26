<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { riskMatrixView, riskZone } from "./views";

// Likelihood × impact grid. Cells shade by score; risks sit in their cell by id.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => riskMatrixView(props.values));
</script>

<template>
  <div class="sk-c-risk" :data-list="values.showList !== false">
    <div class="sk-c-risk-grid-wrap">
      <div class="sk-c-risk-ylabel">{{ ctx.t("likelihood") }}</div>
      <div class="sk-c-risk-grid">
        <template v-for="l in [5, 4, 3, 2, 1]" :key="l">
          <div class="sk-c-risk-axis">{{ l }}</div>
          <div v-for="i in [1, 2, 3, 4, 5]" :key="i" class="sk-c-risk-cell" :data-zone="riskZone(l, i)">
            <span v-for="r in view.at(l, i)" :key="r.id" class="sk-c-risk-id">{{ r.id }}</span>
          </div>
        </template>
        <div />
        <div v-for="i in [1, 2, 3, 4, 5]" :key="`x${i}`" class="sk-c-risk-axis">{{ i }}</div>
      </div>
      <div class="sk-c-risk-xlabel">{{ ctx.t("impact") }}</div>
    </div>
    <table v-if="view.list.length" class="sk-c-table sk-c-risk-list">
      <tr v-for="r in view.list" :key="r.id">
        <td class="sk-c-risk-list-id" :data-zone="riskZone(r.l, r.i)">{{ r.id }}</td>
        <td>
          {{ r.title }}<span v-if="r.owner" class="sk-c-risk-owner">{{ r.owner }}</span>
        </td>
        <td class="sk-c-num">{{ r.l * r.i }}</td>
      </tr>
    </table>
  </div>
</template>
