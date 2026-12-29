<script setup lang="ts">
import { computed } from "vue";
import type { Rule } from "../../src/inspection";
import { useActions } from "./actions";
import SourcePlace from "./SourcePlace.vue";

const props = defineProps<{ rules: Rule[] }>();
const { ask } = useActions();
/** What it was inherited from stands above the rules once. They come from the nearest to the outermost. */
const groups = computed(() => {
  const out: Rule[][] = [];
  for (const r of props.rules) {
    const last = out.at(-1);
    if (last && last[0]!.from?.name === r.from?.name && last[0]!.from?.ref === r.from?.ref) last.push(r);
    else out.push([r]);
  }
  return out;
});
</script>

<template>
  <div v-for="(list, i) in groups" :key="i" class="flex min-w-0 flex-col gap-2">
    <h4 v-if="list[0]!.from" class="text-xs font-semibold text-muted">
      Inherited from
      <button v-if="list[0]!.from.ref" type="button" class="font-mono text-accent underline underline-offset-2" @click="ask({ say: 'pick', ref: list[0]!.from!.ref })">{{ list[0]!.from.name }}</button>
      <span v-else class="font-mono">{{ list[0]!.from.name }}</span>
    </h4>
    <div v-for="(r, j) in list" :key="j" class="min-w-0 rounded-md border border-line p-2 font-mono text-xs">
      <p v-for="a in r.around" :key="a" class="text-muted [overflow-wrap:anywhere]">{{ a }}</p>
      <p class="font-semibold [overflow-wrap:anywhere]">{{ r.selector === "style" ? "style attribute" : r.selector }}</p>
      <ul class="pl-3">
        <li v-for="(d, k) in r.declarations" :key="k" class="[overflow-wrap:anywhere]" :class="d.lost && 'text-muted'">
          <component :is="d.lost ? 's' : 'span'"><span :class="!d.lost && 'text-(--sk-code-name)'">{{ d.name }}</span>: {{ d.value }}{{ d.important ? " !important" : "" }};</component><span v-if="d.lost" class="sr-only"> overridden</span>
        </li>
      </ul>
      <SourcePlace v-if="r.source" :source="r.source" class="mt-1" />
    </div>
  </div>
</template>
