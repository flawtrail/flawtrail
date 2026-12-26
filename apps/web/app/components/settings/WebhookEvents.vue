<script setup lang="ts">
import { ACTIVITY, ACTIVITY_GROUPS, WEBHOOK_EVENTS, type ActivityAction } from "@flawtrail/core";
import { Button, Checkbox, Icon } from "@flawtrail/ui";

// Picks events one by one, grouped like the audit log. Groups start closed
// unless something in them is chosen.
const model = defineModel<ActivityAction[]>({ required: true });

const groups = Object.entries(ACTIVITY_GROUPS).map(([key, label]) => ({ key, label, events: WEBHOOK_EVENTS.filter((e) => ACTIVITY[e].group === key) }));
const open = ref(new Set(groups.filter((g) => g.events.some((e) => model.value.includes(e))).map((g) => g.key)));
const chosen = (events: ActivityAction[]) => events.filter((e) => model.value.includes(e)).length;

function toggleOpen(key: string) {
  if (!open.value.delete(key)) open.value.add(key);
}
function set(events: ActivityAction[], on: boolean) {
  const others = model.value.filter((e) => !events.includes(e));
  model.value = on ? [...others, ...events] : others;
}
</script>

<template>
  <div class="divide-y divide-line rounded-sm border border-line">
    <section v-for="g in groups" :key="g.key">
      <div class="flex items-center gap-2 pr-2">
        <button type="button" class="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-3 py-2 text-left text-sm hover:bg-hover max-sm:py-3" :aria-expanded="open.has(g.key)" :aria-controls="`webhook-events-${g.key}`" @click="toggleOpen(g.key)">
          <Icon :name="open.has(g.key) ? 'chevron-down' : 'chevron-right'" :size="14" class="shrink-0 text-muted" />
          <span class="font-medium text-ink">{{ g.label }}</span>
          <span :class="['ml-auto text-xs tabular-nums', chosen(g.events) ? 'text-accent' : 'text-muted']">{{ chosen(g.events) }} of {{ g.events.length }}</span>
        </button>
        <Button size="xs" variant="ghost" class="w-12" :aria-label="`${chosen(g.events) === g.events.length ? 'Choose none of' : 'Choose all of'} ${g.label}`" @click="set(g.events, chosen(g.events) < g.events.length)">{{ chosen(g.events) === g.events.length ? "None" : "All" }}</Button>
      </div>
      <div v-if="open.has(g.key)" :id="`webhook-events-${g.key}`" class="grid gap-x-4 gap-y-2.5 px-3 pt-1 pb-3 sm:grid-cols-2">
        <Checkbox v-for="e in g.events" :key="e" :model-value="model.includes(e)" :label="eventName(e)" @update:model-value="(on: boolean) => set([e], on)" />
      </div>
    </section>
  </div>
</template>
