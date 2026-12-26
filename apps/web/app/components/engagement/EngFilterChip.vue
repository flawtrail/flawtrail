<script setup lang="ts">
import { Checkbox, Icon, Popover } from "@flawtrail/ui";

// One filter of a list (severity, state, system …): a quiet chip that names
// what is chosen and opens a checklist of the values.
const props = defineProps<{ label: string; options: { value: string; label: string; count?: number }[] }>();
const model = defineModel<string[]>({ default: () => [] });
const summary = computed(() => {
  const chosen = props.options.filter((o) => model.value.includes(o.value));
  if (!chosen.length) return "";
  return chosen.length <= 2 ? chosen.map((o) => o.label).join(", ") : `${chosen.length} chosen`;
});
function toggle(v: string, on: boolean) {
  model.value = on ? [...model.value, v] : model.value.filter((x) => x !== v);
}
</script>

<template>
  <div class="inline-flex max-w-full items-center">
    <Popover placement="bottom-start" content-class="w-60 p-1.5">
      <button
        type="button"
        :class="[
          'inline-flex min-h-7 min-w-0 items-center gap-1.5 py-1 max-sm:min-h-9 border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent',
          model.length ? 'rounded-l-md border-line-strong bg-panel text-ink' : 'rounded-md border-dashed border-line-strong text-muted hover:bg-hover hover:text-ink',
        ]"
      >
        <Icon v-if="!model.length" name="plus" :size="12" />
        {{ label }}<template v-if="summary"><span class="font-normal text-muted">is</span><span class="truncate">{{ summary }}</span></template>
      </button>
      <template #content>
        <div class="flex flex-col">
          <div v-for="o in options" :key="o.value" class="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover">
            <Checkbox :model-value="model.includes(o.value)" :label="o.label" class="min-w-0 flex-1 cursor-pointer" @update:model-value="(v: boolean) => toggle(o.value, v)" />
            <span v-if="o.count !== undefined" class="text-xs tabular-nums text-faint">{{ o.count }}</span>
          </div>
          <p v-if="!options.length" class="px-2 py-3 text-sm text-muted">Nothing to filter by.</p>
        </div>
      </template>
    </Popover>
    <button v-if="model.length" type="button" class="grid h-7 w-6 shrink-0 max-sm:size-9 place-items-center rounded-r-md border border-l-0 border-line-strong text-muted hover:bg-hover hover:text-ink" :aria-label="`Clear the ${label.toLowerCase()} filter`" @click="model = []">
      <Icon name="x" :size="12" />
    </button>
  </div>
</template>
