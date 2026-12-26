<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import SeverityChip from "./SeverityChip.vue";
import { findingAnchor } from "./report";
import { attackPathView } from "./views";

// One attack path: the steps in order, each with the finding that made it
// possible, down to what they led to. composeReport() puts its heading above.
// Breaks across pages between steps.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();
const path = computed(() => attackPathView(props.values, props.ctx));
</script>

<template>
  <div v-if="path" class="sk-c-path" :data-sev="path.severity">
    <ol class="sk-c-path-steps">
      <li v-for="(s, i) in path.steps" :key="i" :data-sev="s.finding?.severity">
        <span class="sk-c-path-n" aria-hidden="true">{{ i + 1 }}</span>
        <div class="sk-c-path-body">
          <p class="sk-c-path-title">{{ s.title }}</p>
          <p v-if="s.finding" class="sk-c-path-finding">
            <SeverityChip :severity="s.finding.severity" :ctx="ctx" />
            <a class="sk-c-xref" :href="`#${findingAnchor(s.finding)}`"><span class="sk-c-ref">{{ s.finding.ref }}</span>{{ s.title === s.finding.title ? "" : ` ${s.finding.title}` }}</a>
          </p>
          <p v-if="s.text" class="sk-c-path-text">{{ s.text }}</p>
        </div>
      </li>
    </ol>
    <div class="sk-c-path-end">
      <span class="sk-c-path-n" aria-hidden="true" />
      <div class="sk-c-path-body">
        <p class="sk-c-path-title">{{ path.outcome }}</p>
        <p class="sk-c-path-finding"><SeverityChip :severity="path.severity" :ctx="ctx" /> {{ ctx.t("asAWhole") }}</p>
      </div>
    </div>
  </div>
  <p v-else class="sk-c-empty">{{ ctx.t("noAttackPaths") }}</p>
</template>
