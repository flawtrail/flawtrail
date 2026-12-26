<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import AddressText from "./AddressText.vue";
import { scopeView } from "./views";

// What was tested and what was explicitly left out: in-scope targets first,
// then out-of-scope ones under their own sub-heading row.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const view = computed(() => scopeView(props.values, props.ctx));
const grouped = computed(() => view.value.outOfScope.length > 0);
</script>

<template>
  <div class="sk-table-wrap sk-c-scope">
    <table>
      <colgroup>
        <col v-for="(w, i) in view.cols" :key="i" :style="{ width: `${w}%` }" />
      </colgroup>
      <thead>
        <tr>
          <th>{{ ctx.t("kind") }}</th>
          <th>{{ ctx.t("target") }}</th>
          <th v-if="view.showSystem">{{ ctx.t("system") }}</th>
          <th>{{ ctx.t("notes") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="grouped" class="sk-c-group">
          <th :colspan="view.cols.length" scope="rowgroup">{{ ctx.t("inScope") }}</th>
        </tr>
        <tr v-for="(s, i) in view.inScope" :key="`in${i}`">
          <td>{{ s.kind }}</td>
          <td class="sk-c-mono"><AddressText :text="s.value" /></td>
          <td v-if="view.showSystem">{{ s.system }}</td>
          <td>{{ s.notes }}</td>
        </tr>
        <template v-if="grouped">
          <tr class="sk-c-group">
            <th :colspan="view.cols.length" scope="rowgroup">{{ ctx.t("outOfScope") }}</th>
          </tr>
          <tr v-for="(s, i) in view.outOfScope" :key="`out${i}`" data-out>
            <td>{{ s.kind }}</td>
            <td class="sk-c-mono"><AddressText :text="s.value" /></td>
            <td v-if="view.showSystem">{{ s.system }}</td>
            <td>{{ s.notes }}</td>
          </tr>
        </template>
        <tr v-if="!view.inScope.length && !view.outOfScope.length">
          <td :colspan="view.cols.length" class="sk-c-empty">{{ ctx.t("noData") }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
