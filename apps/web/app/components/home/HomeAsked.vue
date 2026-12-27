<script setup lang="ts">
import { askStateMeta } from "@flawtrail/core";
import { Badge } from "@flawtrail/ui";

// The tests somebody asked for: a question back first, then what isn't planned
// yet, and the days of what is.
defineProps<{ data: WidgetOf<"asked"> }>();
/** Whoever answers the technical questions has it here too. */
const about = (r: AskItem) => [...(r.mine ? [] : [`${r.askedBy} asked for it.`]), askLine(r, "asker")].filter(Boolean).join(" ");
</script>

<template>
  <HomeCard title="Tests you asked for" to="/engagements?status=asked">
    <ul>
      <li v-for="r in data" :key="r.id" class="border-t border-line">
        <NuxtLink :to="`/ask/${r.id}`" class="flex items-center gap-3 px-5 py-3.5 hover:bg-hover">
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ r.title }}</span>
            <span v-if="about(r)" class="mt-0.5 line-clamp-2 text-xs text-muted [overflow-wrap:anywhere]">{{ about(r) }}</span>
          </span>
          <Badge :tone="askStateMeta(r.state, 'asker').tone">{{ askStateMeta(r.state, "asker").label }}</Badge>
        </NuxtLink>
      </li>
    </ul>
  </HomeCard>
</template>
