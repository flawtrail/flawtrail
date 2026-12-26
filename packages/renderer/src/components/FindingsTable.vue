<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import SeverityChip from "./SeverityChip.vue";
import { findingAnchor, fmtScore, statusLabel } from "./report";
import { findingsTableView } from "./views";

// The findings overview: one row per finding, most severe first. Titles link
// to the finding's own heading. Breaks across pages by row, repeating the
// header row.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => findingsTableView(props.values, props.ctx));
const shows = (key: string) => view.value.cols.some((c) => c.key === key);
</script>

<template>
  <div class="sk-table-wrap sk-c-findings">
    <table>
      <colgroup>
        <col v-for="c in view.cols" :key="c.key" :style="{ width: `${c.w}%` }" />
      </colgroup>
      <thead>
        <tr>
          <th v-for="c in view.cols" :key="c.key" :class="c.key === 'cvss' ? 'sk-c-num' : undefined">{{ ctx.t(c.label) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="f in view.rows" :key="f.id">
          <td class="sk-c-ref">{{ f.ref }}</td>
          <td><a class="sk-c-xref" :href="`#${findingAnchor(f)}`">{{ f.title }}</a></td>
          <td :data-label="ctx.t('severity')"><SeverityChip :severity="f.severity" :ctx="ctx" /></td>
          <td class="sk-c-num" :data-label="ctx.t('cvss')">{{ f.cvss ? fmtScore(f.cvss.score, ctx.lang) : "–" }}</td>
          <td v-if="shows('system')" :data-label="ctx.t('system')">{{ f.system }}</td>
          <td v-if="shows('status')" :data-label="ctx.t('status')">{{ statusLabel(ctx, f.status) }}</td>
        </tr>
        <tr v-if="!view.rows.length">
          <td :colspan="view.cols.length" class="sk-c-empty">{{ ctx.t("noFindings") }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
