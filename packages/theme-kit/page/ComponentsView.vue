<script setup lang="ts">
import { THEME_COMPONENT_PREFIX, build, composeReport, type DocNode } from "@flawtrail/core";
import { ComponentPropsForm } from "@flawtrail/editor";
import { ComponentHost, DocumentBody, DocumentRoot, type ComponentDef } from "@flawtrail/renderer";
import { Icon } from "@flawtrail/ui";
import { computed, reactive, ref, watch } from "vue";
import type { ReportAnswer } from "./api";
import { contextOf } from "./kit";

// Every component a report in this theme can have, each with its properties to try. One
// that the theme draws its own way stands beside the built-in one.
const props = defineProps<{ answer: ReportAnswer }>();

const ctx = computed(() => contextOf(props.answer));
const drawn = computed(() => new Set(Object.keys(props.answer.report.tokens.code?.components ?? {})));
const taken = computed(() => new Set(props.answer.report.components.map((c) => c.name)));
const isOwn = (d: ComponentDef) => d.name.startsWith(THEME_COMPONENT_PREFIX) || taken.value.has(d.name);
const groups = computed(() => {
  const list = ctx.value.components;
  return [
    { name: "The theme's own", items: list.filter(isOwn) },
    { name: "Drawn its own way", items: list.filter((d) => !isOwn(d) && drawn.value.has(d.name)) },
    { name: "Built in", items: list.filter((d) => !isOwn(d) && !drawn.value.has(d.name)) },
  ].filter((g) => g.items.length);
});
const chosen = ref("");
const current = computed(() => {
  const all = groups.value.flatMap((g) => g.items);
  return all.find((d) => d.name === chosen.value) ?? all[0];
});
watch(current, (d) => d && (chosen.value = d.name), { immediate: true });

const values = reactive<Record<string, Record<string, unknown>>>({});
const set = computed(() => values[chosen.value] ?? {});
const isOverride = computed(() => !!current.value && !isOwn(current.value) && drawn.value.has(current.value.name));
const papers = computed(() => (isOverride.value ? [{ name: "In this theme", ctx: ctx.value }, { name: "Built in", ctx: contextOf(props.answer, [chosen.value]) }] : [{ name: "", ctx: ctx.value }]));

/** As in a report, where the findings each get a heading of their own. */
const doc = computed<DocNode | null>(() => {
  const d = current.value;
  if (!d) return null;
  const whole = composeReport([{ id: "kit", title: d.label, content: build.doc(build.cmp(d.name, set.value)) }], props.answer.report.data);
  return { ...whole, content: whole.content?.slice(1) };
});
</script>

<template>
  <div v-if="current" class="grid h-full grid-rows-[auto_1fr] md:grid-cols-[15rem_1fr] md:grid-rows-1">
    <nav aria-label="Components" class="max-h-44 overflow-y-auto border-b border-line bg-panel p-3 md:max-h-none md:border-r md:border-b-0">
      <section v-for="g in groups" :key="g.name" class="mb-4">
        <h2 class="mb-1 px-2 text-xs font-semibold text-muted">{{ g.name }}</h2>
        <ul>
          <li v-for="d in g.items" :key="d.name">
            <button type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-hover aria-[current=true]:bg-active aria-[current=true]:font-medium" :aria-current="d.name === chosen ? 'true' : undefined" @click="chosen = d.name">
              <Icon :name="d.icon" :size="15" class="shrink-0 text-muted" /><span class="[overflow-wrap:anywhere]">{{ d.label }}</span>
            </button>
          </li>
        </ul>
      </section>
    </nav>

    <div class="overflow-y-auto p-4 md:p-6" tabindex="0" role="region" :aria-label="current.label">
      <header class="mb-4 max-w-3xl">
        <h2 class="text-lg font-semibold">{{ current.label }}</h2>
        <p v-if="current.description" class="mt-0.5 text-sm text-muted">{{ current.description }}</p>
        <code class="mt-2 inline-block rounded bg-sunken px-1.5 py-0.5 font-mono text-xs text-ink-2">&lt;{{ current.name }} /&gt;</code>
      </header>
      <div class="grid items-start gap-6" :class="{ 'xl:grid-cols-[1fr_18rem]': current.args.length }">
        <div class="grid min-w-0 gap-5" :class="isOverride && '2xl:grid-cols-2'">
          <section v-for="p in papers" :key="p.name" class="min-w-0">
            <h3 v-if="p.name" class="mb-2 text-sm font-semibold">{{ p.name }}</h3>
            <div class="overflow-x-auto rounded-lg border border-line shadow-sm" tabindex="0" role="group" :aria-label="p.name || 'Preview'">
              <DocumentRoot :ctx="p.ctx">
                <div style="padding: 9mm; background: var(--d-bg); overflow-wrap: anywhere">
                  <p v-if="current.inline" class="sk-prose" style="margin: 0"><ComponentHost :name="current.name" :props="set" inline :ctx="p.ctx" /></p>
                  <DocumentBody v-else :doc="doc" :ctx="p.ctx" />
                </div>
              </DocumentRoot>
            </div>
          </section>
        </div>
        <section v-if="current.args.length" class="rounded-lg border border-line bg-panel p-4">
          <h3 class="mb-3 text-sm font-semibold">Properties</h3>
          <ComponentPropsForm :key="current.name" :args="current.args" :props="set" :field-defs="answer.report.fields" @update="(v) => (values[chosen] = v)" />
        </section>
      </div>
    </div>
  </div>
</template>
