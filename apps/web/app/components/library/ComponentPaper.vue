<script setup lang="ts">
import { build, composeReport, reportText, type DocNode } from "@flawtrail/core";
import { pieces } from "@flawtrail/i18n";
import { ComponentHost, DocumentBody, DocumentRoot, type RenderContext } from "@flawtrail/renderer";

// One component on paper, in a report theme and with a report's findings: in the
// library and in the component designer. What stands in a sentence gets one around it.
const props = withDefaults(defineProps<{ ctx: RenderContext; name: string; label: string; inline?: boolean; values?: Record<string, unknown>; /** The level that the first heading on the paper has in the page. */ level?: number }>(), { values: () => ({}), level: 3 });

const t = (key: Parameters<typeof reportText>[1], values?: Record<string, string | number>) => reportText(props.ctx.lang, key, values);
// As in a report, where the findings and the attack paths each get a heading of their own.
const doc = computed<DocNode>(() => {
  const whole = composeReport([{ id: "sample", title: props.label, content: build.doc(build.cmp(props.name, props.values)) }], props.ctx.report);
  return { ...whole, content: whole.content?.slice(1) };
});
const engagement = computed(() => props.ctx.report.engagement);
const paper = useTemplateRef<HTMLElement>("paper");
useNestedHeadings(paper, props.level);
</script>

<template>
  <div ref="paper" class="sk-narrow-paper sk-scroll overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
    <DocumentRoot :ctx="ctx">
      <div style="padding: clamp(14px, 2vw, 9mm); background: var(--d-bg); overflow-wrap: anywhere">
        <div v-if="inline" class="sk-prose">
          <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; color: var(--d-primary); font: 600 0.8em var(--d-font-heading); border-bottom: 1px solid var(--d-border); padding-bottom: 3mm">
            <span>{{ engagement.code }}</span><span>{{ t("sample.summary") }}</span>
          </div>
          <h3 style="margin: 5mm 0 2mm; font-size: 1.5em">{{ engagement.title }}</h3>
          <p v-if="name === 'finding-count'" style="margin: 0">
            <template v-for="(part, i) in pieces(t('sample.match', { count: ctx.report.findings.length }), ['shown'])" :key="i">
              <strong v-if="'name' in part" style="color: var(--d-primary)"><ComponentHost :name="name" :props="values" inline :ctx="ctx" /></strong>
              <template v-else>{{ part.text }}</template>
            </template>
          </p>
          <p v-else style="margin: 0">{{ label }}: <ComponentHost :name="name" :props="values" inline :ctx="ctx" /></p>
        </div>
        <DocumentBody v-else :doc="doc" :ctx="ctx" />
      </div>
    </DocumentRoot>
  </div>
</template>
