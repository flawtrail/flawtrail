<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import AddressText from "./AddressText.vue";
import { activityLogView } from "./views";

// What was run against the targets, day by day, from the activity log in the journal.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => activityLogView(props.values, props.ctx));
</script>

<template>
  <div class="sk-table-wrap sk-c-scope sk-c-log">
    <table>
      <colgroup>
        <col v-for="(w, i) in view.cols" :key="i" :style="{ width: `${w}%` }" />
      </colgroup>
      <thead>
        <tr>
          <th>{{ ctx.t("time") }}</th>
          <th v-if="view.showWho">{{ ctx.t("who") }}</th>
          <th>{{ ctx.t("activity") }}</th>
          <th>{{ ctx.t("target") }}</th>
          <th>{{ ctx.t("outcome") }}</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="d in view.days" :key="d.day">
          <tr class="sk-c-group">
            <th :colspan="view.cols.length" scope="rowgroup">{{ d.day }}</th>
          </tr>
          <tr v-for="(r, i) in d.rows" :key="i">
            <td>{{ r.time }}</td>
            <td v-if="view.showWho">{{ r.who }}</td>
            <td>{{ r.tool }}<span v-if="r.command" class="sk-c-log-more sk-c-mono">{{ r.command }}</span></td>
            <td><span class="sk-c-mono"><AddressText :text="r.target" /></span><span v-if="r.source" class="sk-c-log-more">{{ r.source }}</span></td>
            <td>{{ r.outcome }}</td>
          </tr>
        </template>
        <tr v-if="!view.days.length">
          <td :colspan="view.cols.length" class="sk-c-empty">{{ ctx.t("noData") }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="view.days.length" class="sk-c-log-note">{{ view.notes.join(" ") }}</p>
  </div>
</template>
