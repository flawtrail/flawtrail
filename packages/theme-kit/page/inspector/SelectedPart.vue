<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";
import { computed, ref, watch } from "vue";
import type { Inspection } from "../../src/inspection";
import { useActions } from "./actions";
import SourcePlace from "./SourcePlace.vue";

// Which element it is: what it is in, where it was written, and which one of several.
const props = defineProps<{ it: Inspection }>();
const { ask } = useActions();

const AROUND = 4;
const every = ref(false);
watch(() => props.it.ref, () => (every.value = false));
const hidden = computed(() => (every.value || props.it.path.length <= AROUND + 1 ? 0 : props.it.path.length - AROUND));
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2">
    <nav aria-label="What it is in">
      <ol class="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs text-muted">
        <li v-if="hidden"><button type="button" class="rounded px-1 py-0.5 hover:bg-hover hover:text-ink" :aria-label="`Show ${hidden} more around it`" @click="every = true">…</button></li>
        <li v-for="(p, i) in it.path.slice(hidden)" :key="p.ref" class="flex min-w-0 items-center gap-1">
          <Icon v-if="i || hidden" name="chevron-right" :size="12" class="shrink-0" />
          <button type="button" class="inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 hover:bg-hover hover:text-ink aria-[current=true]:font-semibold aria-[current=true]:text-ink" :aria-current="p.ref === it.ref ? 'true' : undefined" @click="ask({ say: 'pick', ref: p.ref })">
            <Icon v-if="p.component" name="component" :size="12" class="shrink-0" /><span class="[overflow-wrap:anywhere]"><span v-if="p.component" class="sr-only">Component </span>{{ p.name }}</span>
          </button>
        </li>
      </ol>
    </nav>

    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h3 class="min-w-0 font-mono text-base font-semibold text-accent [overflow-wrap:anywhere]">{{ it.name }}</h3>
      <div v-if="it.instance.of > 1" class="flex items-center" role="group" aria-label="The same line of the theme draws">
        <Button size="xs" variant="ghost" square icon="chevron-left" aria-label="Previous one" @click="ask({ say: 'instance', by: 'previous' })" />
        <span class="px-1 text-xs tabular-nums text-muted">{{ it.instance.n }} of {{ it.instance.of }}</span>
        <Button size="xs" variant="ghost" square icon="chevron-right" aria-label="Next one" @click="ask({ say: 'instance', by: 'next' })" />
      </div>
    </div>

    <template v-if="it.origin === 'theme'"><SourcePlace :source="it.source!" /></template>
    <template v-else>
      <p class="text-xs text-muted">
        Flawtrail draws this itself.
        <template v-if="it.source">The nearest line of the theme<template v-if="it.near"> is of <button type="button" class="font-mono text-accent underline underline-offset-2" @click="ask({ say: 'pick', ref: it.near.ref })">{{ it.near.name }}</button></template>:</template>
      </p>
      <SourcePlace v-if="it.source" :source="it.source" />
    </template>
  </div>
</template>
