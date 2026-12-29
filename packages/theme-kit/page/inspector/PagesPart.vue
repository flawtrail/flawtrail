<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";
import { computed } from "vue";
import type { Inspection, Link, Reason } from "../../src/inspection";
import { useActions } from "./actions";
import SourcePlace from "./SourcePlace.vue";

// Why it is on this page: what the paginator decided, with its own numbers.
const props = defineProps<{ it: Inspection }>();
const { ask } = useActions();
const ICON: Record<Reason["kind"], string> = { moved: "arrow-down-to-line", split: "scissors", repeated: "repeat", break: "separator-horizontal", start: "file-text", fits: "circle-check", smaller: "minimize-2", over: "triangle-alert", margin: "panel-top", unknown: "info" };
/** What had to do with it and can be selected. */
const others = (r: Reason): Link[] => [r.by, r.part?.link].filter((o, i, all): o is Link => !!o && o.ref !== props.it.ref && all.findIndex((x) => x?.ref === o.ref) === i);
const part = computed(() => props.it.parts.indexOf(props.it.page ?? 0) + 1);
</script>

<template>
  <section aria-label="Pagination" class="flex min-w-0 flex-col gap-3">
    <h3 class="text-sm font-semibold">Pagination</h3>
    <p v-if="!it.page" class="text-sm text-muted">There are no pages here. In the report you see why something is on its page.</p>
    <template v-else>
      <div v-if="it.parts.length > 1" class="flex flex-wrap items-center gap-1" role="group" aria-label="Parts of it">
        <Button size="xs" variant="ghost" square icon="chevron-left" aria-label="Previous part" :disabled="part < 2" @click="ask({ say: 'part', by: 'previous' })" />
        <span class="text-sm tabular-nums">Part {{ part }} of {{ it.parts.length }}<span class="text-muted">, pages {{ it.parts[0] }} to {{ it.parts.at(-1) }}</span></span>
        <Button size="xs" variant="ghost" square icon="chevron-right" aria-label="Next part" :disabled="part >= it.parts.length" @click="ask({ say: 'part', by: 'next' })" />
      </div>
      <ul class="flex flex-col gap-3">
        <li v-for="(r, i) in it.reasons" :key="i" class="flex gap-2">
          <Icon :name="ICON[r.kind]" :size="16" :class="['mt-0.5 shrink-0', r.kind === 'fits' ? 'text-success' : r.kind === 'over' ? 'text-danger' : 'text-accent']" />
          <div class="min-w-0">
            <p class="text-sm font-medium">{{ r.title }}</p>
            <p class="mt-0.5 text-sm text-ink-2 [overflow-wrap:anywhere]">{{ r.text }}</p>
            <div v-if="others(r).length" class="mt-1.5 flex flex-wrap gap-1.5">
              <Button v-for="o in others(r)" :key="o.ref" size="xs" class="max-w-full" @click="ask({ say: 'pick', ref: o.ref })">Select {{ o.name }}</Button>
            </div>
            <SourcePlace v-if="r.source" :source="r.source" class="mt-1" />
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>
