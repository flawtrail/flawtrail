<script setup lang="ts">
import { Checkbox, Icon, Popover, TextField } from "@flawtrail/ui";

// One filter of a list (severity, state, owner …): a quiet chip that names
// what is chosen and opens a checklist of the values. Long lists can be searched.
const props = defineProps<{ label: string; options: { value: string; label: string; count?: number; icon?: string }[]; pending?: boolean }>();
const model = defineModel<string[]>({ default: () => [] });
const open = defineModel<boolean>("open", { default: false });
const summary = computed(() => {
  if (!model.value.length) return "";
  const chosen = model.value.map((v) => props.options.find((o) => o.value === v)?.label ?? "").filter(Boolean);
  return chosen.length === model.value.length && chosen.length <= 2 ? chosen.join(", ") : $t("app.filter.chosen", { count: model.value.length });
});
function toggle(v: string, on: boolean) {
  model.value = on ? [...model.value, v] : model.value.filter((x) => x !== v);
}
const MANY = 9;
const SHOWN = 60;
const search = ref("");
watch(open, () => (search.value = ""));
const found = computed(() => {
  const q = search.value.trim().toLocaleLowerCase();
  return q ? props.options.filter((o) => o.label.toLocaleLowerCase().includes(q)) : props.options;
});
</script>

<template>
  <div class="inline-flex max-w-full items-center">
    <Popover v-model:open="open" placement="bottom-start" content-class="w-64 p-1.5">
      <button
        type="button"
        :class="[
          'inline-flex min-h-7 min-w-0 items-center gap-1.5 py-1 max-sm:min-h-9 border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent',
          model.length ? 'rounded-l-md border-line-strong bg-panel text-ink' : 'rounded-md border-dashed border-line-strong text-muted hover:bg-hover hover:text-ink',
        ]"
      >
        <Icon v-if="!model.length" name="plus" :size="12" />
        {{ label }}<template v-if="summary"><span class="font-normal text-muted">{{ $t("app.filter.is") }}</span><span class="truncate">{{ summary }}</span></template>
      </button>
      <template #content>
        <TextField v-if="options.length > MANY" v-model="search" icon="search" size="sm" class="mb-1.5" :placeholder="$t('app.filter.search')" :aria-label="$t('app.filter.search')" />
        <div class="sk-scroll flex max-h-72 flex-col overflow-y-auto">
          <div v-for="o in found.slice(0, SHOWN)" :key="o.value" class="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover">
            <Checkbox :model-value="model.includes(o.value)" :label="o.label" class="min-w-0 flex-1 cursor-pointer" @update:model-value="(v: boolean) => toggle(o.value, v)" />
            <span v-if="o.count !== undefined" class="text-xs tabular-nums text-faint">{{ formatNumber(o.count) }}</span>
          </div>
          <p v-if="found.length > SHOWN" class="px-2 py-2 text-xs text-muted">{{ $t("app.filter.searchMore", { count: found.length - SHOWN }) }}</p>
          <p v-if="!found.length" class="px-2 py-3 text-sm text-muted">{{ pending ? $t("app.filter.loading") : $t("app.filter.none") }}</p>
        </div>
      </template>
    </Popover>
    <button v-if="model.length" type="button" class="grid h-7 w-6 shrink-0 max-sm:size-9 place-items-center rounded-r-md border border-l-0 border-line-strong text-muted hover:bg-hover hover:text-ink" :aria-label="$t('app.filter.clear', { name: label })" @click="model = []">
      <Icon name="x" :size="12" />
    </button>
  </div>
</template>
