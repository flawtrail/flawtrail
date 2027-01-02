<script setup lang="ts">
import { Button, Checkbox, Menu, Popover, type MenuEntry } from "@flawtrail/ui";

// What narrows a list down: the search, the filters that are used most, and the others once somebody adds them. All of it is
// in the page's address, so a list can be sent to somebody, saved as a view, and come back to.
const props = defineProps<{
  tab: "hosts" | "domains" | "applications";
  query: ListQuery;
  filters: ListFilter[];
  /** Customer, place and filters, as the server takes them. */
  within: Record<string, unknown>;
  /** What the chosen people, systems and sources are called. */
  called: Record<string, string>;
  /** Columns that can be shown, and those that are. */
  columns: { value: string; label: string }[];
}>();
const emit = defineEmits<{ change: [q: ListQuery] }>();
const shown = defineModel<string[]>("shown", { required: true });

const ALWAYS: readonly FilterKey[] = ["exposure", "owner", "tag"];
/** Added a moment ago: it stays as long as it is open or has something in it. */
const added = ref<FilterKey | null>(null);
watch(() => props.tab, () => (added.value = null));
const chips = computed(() => {
  // The ones that are always there stay first, and one that was added a moment ago comes last.
  const place = (f: ListFilter) => (ALWAYS.includes(f.key) ? 0 : f.key === added.value ? 2 : 1);
  return props.filters.filter((f) => place(f) !== 1 || chosenIn(props.query, f.key).length).sort((a, b) => place(a) - place(b));
});
function set(key: FilterKey, values: string[]) {
  emit("change", choose(props.query, key, values));
}
const others = computed<MenuEntry[]>(() => {
  const free = props.filters.filter((f) => !chips.value.includes(f));
  const group = (keys: (f: ListFilter) => boolean): MenuEntry[] => free.filter(keys).map((f) => ({ label: f.label, onSelect: () => add(f.key) }));
  const when = ["seen", "stale", "first", "changed", "expires", "state"];
  const own = group((f) => f.key.startsWith("field:"));
  const times = group((f) => when.includes(f.key));
  return [...group((f) => !when.includes(f.key) && !f.key.startsWith("field:")), ...(own.length ? [{ separator: true as const }, ...own] : []), ...(times.length ? [{ separator: true as const }, ...times] : [])];
});
const opened = ref<FilterKey | null>(null);
function add(key: FilterKey) {
  added.value = key;
  // The menu gives the focus back first. Opened before that, it would close at once.
  setTimeout(() => (opened.value = key), 60);
}
function toggled(key: FilterKey, on: boolean) {
  if (on) return void (opened.value = key);
  if (opened.value === key) opened.value = null;
  if (added.value === key) added.value = null;
}
const filtered = computed(() => FILTERS.some((k) => props.query[k]));

const search = useTemplateRef<{ focus: () => void }>("search");
defineExpose({ focus: () => search.value?.focus() });
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 pb-4" role="search" :aria-label="$t('inventory.search.filters')">
    <InventorySearch ref="search" :query="query" :filters="filters" :within="within" :label="$t(tab === 'domains' ? 'inventory.list.searchDomains' : tab === 'hosts' ? 'inventory.list.searchHosts' : 'app.filter.search')" @change="emit('change', $event)" />
    <slot name="ask" />
    <FacetChip v-for="f in chips" :key="f.key" :filter="f" :within="within" :called="called" :model-value="chosenIn(query, f.key)" :open="opened === f.key" @update:model-value="set(f.key, $event)" @update:open="toggled(f.key, $event)" />
    <Menu :items="others" width="min-w-52"><Button size="xs" variant="ghost" icon="list-filter" class="max-sm:min-h-9">{{ $t("inventory.search.add") }}</Button></Menu>
    <Button v-if="filtered" size="xs" variant="ghost" class="max-sm:min-h-9" @click="emit('change', Object.fromEntries(FILTERS.map((k) => [k, undefined])))">{{ $t("inventory.list.clear") }}</Button>
    <div class="ml-auto flex items-center gap-1 max-sm:ml-0">
      <slot />
      <!-- Cards, where there is no room for a table, have no columns. -->
      <div class="@max-[42rem]/page:hidden">
        <Popover placement="bottom-end" content-class="w-80 p-4">
          <Button size="xs" variant="ghost" square icon="columns-3" class="max-sm:size-9" :aria-label="$t('inventory.filter.columns')" :title="$t('inventory.filter.columns')" />
          <template #content>
            <fieldset>
              <legend class="float-left mb-2 w-full text-sm font-medium text-ink">{{ $t("inventory.filter.columns") }}</legend>
              <div class="clear-both grid grid-cols-2 gap-x-3 gap-y-2">
                <Checkbox v-for="c in columns" :key="c.value" :model-value="shown.includes(c.value)" :label="c.label" @update:model-value="(on: boolean) => (shown = on ? [...shown, c.value] : shown.filter((x) => x !== c.value))" />
              </div>
            </fieldset>
          </template>
        </Popover>
      </div>
    </div>
  </div>
</template>
