<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import SeverityChip from "./SeverityChip.vue";
import { severityScaleView } from "./views";

// The rating scale the report uses: what each severity means, the CVSS base
// scores it covers and how long the owner has to fix it (the organisation's
// SLA, from the report data).
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => severityScaleView(props.values, props.ctx));
</script>

<template>
  <div class="sk-table-wrap sk-c-scale">
    <table>
      <colgroup>
        <col style="width: 17%" />
        <col style="width: 14%" />
        <col />
        <col v-if="view.showSla" style="width: 17%" />
      </colgroup>
      <thead>
        <tr>
          <th>{{ ctx.t("rating") }}</th>
          <th>{{ ctx.t("cvss") }}</th>
          <th>{{ ctx.t("meaning") }}</th>
          <th v-if="view.showSla">{{ ctx.t("timeToFix") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in view.rows" :key="r.severity">
          <td><SeverityChip :severity="r.severity" :ctx="ctx" /></td>
          <td class="sk-c-tnum" :data-label="ctx.t('cvss')">{{ r.range }}</td>
          <td>{{ r.meaning }}</td>
          <td v-if="view.showSla" :data-label="ctx.t('timeToFix')">{{ r.sla }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
