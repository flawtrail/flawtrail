<script setup lang="ts">
import { Button, Checkbox, Popover, Select, TextField } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";
import { EXPOSURES } from "@flawtrail/core/inventory";

// What narrows a list down: the search, the three filters that are used most, and the rest behind a button. All of it is in
// the page's address, so a list can be sent to somebody, saved as a view, and come back to.

type Facets = InternalApi["/api/inventory/facets"]["get"];
const props = defineProps<{
  tab: "hosts" | "domains" | "applications";
  query: ListQuery;
  facets: Facets | null;
  /** Columns that can be shown, and those that are. */
  columns: { value: string; label: string }[];
}>();
const emit = defineEmits<{ change: [q: ListQuery] }>();
const shown = defineModel<string[]>("shown", { required: true });

const several = (key: "exposure" | "owner" | "tag" | "environment") =>
  computed({ get: () => props.query[key]?.split(",") ?? [], set: (v: string[]) => emit("change", { [key]: v.join(",") || undefined }) });
const exposure = several("exposure");
const owner = several("owner");
const tag = several("tag");
const environment = several("environment");
const one = (key: "system" | "stale" | "changed" | "state", none = "") =>
  computed({ get: () => props.query[key] ?? none, set: (v: string) => emit("change", { [key]: v === none ? undefined : v }) });
const system = one("system");
const stale = one("stale");
const changed = one("changed");
const state = one("state", "active");

const search = ref(props.query.q ?? "");
watch(() => props.query.q, (q) => q !== search.value.trim() && (search.value = q ?? ""));
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (v) => {
  clearTimeout(timer);
  if (v.trim() !== (props.query.q ?? "")) timer = setTimeout(() => emit("change", { q: v.trim() || undefined }), 250);
});
const port = ref(props.query.port ?? "");
watch(() => props.query.port, (p) => (port.value = p ?? ""));
const portError = computed(() => (port.value && !/^\d{1,5}(\/(tcp|udp|sctp))?$/.test(port.value.trim()) ? $t("inventory.filter.portHelp") : null));
const setPort = () => !portError.value && emit("change", { port: port.value.trim() || undefined });

const f = computed(() => props.facets);
const exposures = computed(() => EXPOSURES.map((e) => ({ value: e, label: exposureLabel(e), count: f.value?.exposure[e] ?? 0 })));
const owners = computed(() => [{ value: "none", label: $t("inventory.list.unassigned") }, ...(f.value?.owners ?? []).map((o) => ({ value: o.id, label: o.name, count: o.count }))]);
const tags = computed(() => [{ value: "none", label: $t("inventory.list.noTags") }, ...(f.value?.tags ?? []).map((t) => ({ value: t.tag, label: t.tag, count: t.count }))]);
const environments = computed(() => (f.value?.environments ?? []).map((e) => ({ value: e.name, label: e.name, count: e.count })));
/** The fields that the settings let one filter by. */
const chosenIn = computed(() => fieldFilter(props.query.fields));
const own = computed(() => (f.value?.fields ?? []).filter((d) => d.values.length || chosenIn.value[d.key]).map((d) => ({
  key: d.key, label: d.label,
  options: d.values.map((v) => ({ value: JSON.stringify(v.value), label: v.name || fieldText(v.value), count: v.count })),
  chosen: (chosenIn.value[d.key] ?? []).map((v) => JSON.stringify(v)),
})));
function choose(key: string, values: string[]) {
  const all = Object.entries({ ...chosenIn.value, [key]: values.map((v) => JSON.parse(v) as unknown) }).filter(([, v]) => v.length);
  emit("change", { fields: all.length ? JSON.stringify(Object.fromEntries(all)) : undefined });
}
const systems = computed(() => [{ value: "", label: $t("inventory.filter.anySystem") }, ...(f.value?.systems ?? []).map((s) => ({ value: s.id, label: s.name }))]);
const days = computed(() => [{ value: "", label: $t("inventory.filter.whenever") }, ...[1, 7, 30, 90, 365].map((n) => ({ value: String(n), label: $t("inventory.filter.day", { count: n }) }))]);
const states = computed(() => (["active", "retired", "archived", "any"] as const).map((s) => ({ value: s, label: $t(`inventory.filter.states.${s}`) })));
const more = computed(() => (["system", "stale", "changed", "state", "port"] as const).filter((k) => props.query[k]).length);
const filtered = computed(() => FILTERS.some((k) => props.query[k]));

const box = useTemplateRef<HTMLElement>("box");
defineExpose({ focus: () => box.value?.querySelector("input")?.focus() });
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 pb-4">
    <div ref="box" class="relative w-full sm:w-72">
      <TextField v-model="search" icon="search" size="sm" :placeholder="$t(tab === 'domains' ? 'inventory.list.searchDomains' : tab === 'hosts' ? 'inventory.list.searchHosts' : 'app.filter.search')" :aria-label="$t(tab === 'domains' ? 'inventory.list.searchDomains' : tab === 'hosts' ? 'inventory.list.searchHosts' : 'app.filter.search')" :title="$t('inventory.list.searchHelp')" input-class="[&:not(:placeholder-shown)]:pr-3" />
      <span v-if="!search" class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 max-lg:hidden" aria-hidden="true"><kbd class="sk-kbd">/</kbd></span>
    </div>
    <FilterChip v-model="exposure" :label="$t('inventory.list.exposure')" :options="exposures" :pending="!f" />
    <FilterChip v-model="owner" :label="$t('inventory.facts.owner')" :options="owners" :pending="!f" />
    <FilterChip v-model="tag" :label="$t('inventory.list.tag')" :options="tags" :pending="!f" />
    <FilterChip v-if="environments.length > 1 || environment.length" v-model="environment" :label="$t('inventory.filter.environment')" :options="environments" :pending="!f" />
    <FilterChip v-for="d in own" :key="d.key" :model-value="d.chosen" :label="d.label" :options="d.options" @update:model-value="(v?: string[]) => choose(d.key, v ?? [])" />
    <Popover placement="bottom-end" content-class="w-80 p-4">
      <Button size="xs" :variant="more ? 'secondary' : 'ghost'" icon="sliders-horizontal" :square="!more" :aria-label="$t('inventory.list.filters')" class="max-sm:min-h-9">{{ more || "" }}</Button>
      <template #content>
        <div class="flex flex-col gap-3">
          <Select v-if="systems.length > 1 || system" v-model="system" :label="$t('inventory.filter.system')" :options="systems" />
          <TextField v-if="tab === 'hosts'" v-model="port" size="sm" :label="$t('inventory.filter.port')" :placeholder="$t('inventory.filter.portHelp')" :error="portError" @change="setPort" @keydown.enter="setPort" />
          <div class="grid grid-cols-2 gap-3">
            <Select v-model="stale" :label="$t('inventory.filter.stale')" :options="days" />
            <Select v-model="changed" :label="$t('inventory.filter.changed')" :options="days" />
          </div>
          <Select v-model="state" :label="$t('inventory.filter.state')" :options="states" />
          <fieldset class="border-t border-line pt-3">
            <legend class="float-left mb-2 w-full text-sm font-medium text-ink">{{ $t("inventory.filter.columns") }}</legend>
            <div class="clear-both grid grid-cols-2 gap-x-3 gap-y-2">
              <Checkbox v-for="c in columns" :key="c.value" :model-value="shown.includes(c.value)" :label="c.label" @update:model-value="(on: boolean) => (shown = on ? [...shown, c.value] : shown.filter((x) => x !== c.value))" />
            </div>
          </fieldset>
        </div>
      </template>
    </Popover>
    <Button v-if="filtered" size="xs" variant="ghost" class="max-sm:min-h-9" @click="emit('change', Object.fromEntries(FILTERS.map((k) => [k, undefined])))">{{ $t("inventory.list.clear") }}</Button>
  </div>
</template>
