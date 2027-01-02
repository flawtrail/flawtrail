<script setup lang="ts">
import { Button, Checkbox, Field, Icon, Menu, Segmented, Select, SuggestField, TextArea, toast, type MenuEntry } from "@flawtrail/ui";
import { ANY_INVENTORY, ASSET_TYPES, MODES, type AssetType, type Mode, type SourceMapping, type SourceRules } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// What one source may do: whose inventories it reaches, what counts at once and what waits for somebody, which fields are
// its own, and which of its fields go where. All of it can be tried with one record before it is saved.
type Sources = InternalApi["/api/inventory/settings/sources"]["get"];
type Source = Sources["items"][number];
const props = defineProps<{ source: Source; others: Source[]; customers: Sources["customers"]; fields: Sources["fields"] }>();
const emit = defineEmits<{ back: []; saved: [] }>();

/** Values that are called something else here, one on each line: Prod = Production. */
interface Line { from: string; to: string; values: string; open: boolean }
const linesOf = (m: SourceMapping): Line[] => m.fields.map((f) => ({ from: f.from, to: f.to, values: Object.entries(f.values).map(([a, b]) => `${a} = ${b}`).join("\n"), open: false }));
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const rules = ref<SourceRules>(copy(props.source.rules) as SourceRules);
const lines = ref<Line[]>(linesOf(props.source.mapping as SourceMapping));
const forget = ref<string[]>([]);
const kinds = ref<"all" | "some">(props.source.rules.types.length ? "some" : "all");
function valuesOf(text: string): Record<string, string> {
  return Object.fromEntries(text.split("\n").flatMap((l) => { const at = l.indexOf("="); return at > 0 && l.slice(at + 1).trim() ? [[l.slice(0, at).trim().slice(0, 200), l.slice(at + 1).trim().slice(0, 200)]] : []; }));
}
const mapping = computed(() => ({ fields: lines.value.filter((l) => l.from.trim() && l.to).map((l) => ({ from: l.from.trim(), to: l.to, values: valuesOf(l.values) })) }));
const wanted = computed<SourceRules>(() => ({ ...rules.value, types: kinds.value === "all" ? [] : rules.value.types }));
const rulesChanged = computed(() => !sameSetting(wanted.value, props.source.rules));
const mappingChanged = computed(() => !sameSetting(mapping.value.fields, props.source.mapping.fields) || !!forget.value.length);
const dirty = computed(() => rulesChanged.value || mappingChanged.value);

const labelOf = (key: string) => props.fields.find((f) => f.key === key)?.label || sourceFieldName(key);
const modes = computed(() => MODES.map((m) => ({ value: m, label: $t(`inventory.settings.sources.mode.${m}`) })));
const MAY = ["creates", "sees", "exposure", "tags", "others"] as const;
const flip = <T extends string>(list: T[], v: T, on: boolean): T[] => (on ? [...list, v] : list.filter((x) => x !== v));

// ── Fields with a rule of their own ──
const named = computed(() => Object.entries(rules.value.fields) as [string, Mode][]);
const free = computed<MenuEntry[]>(() => props.fields.filter((f) => !(f.key in rules.value.fields)).map((f) => ({ label: labelOf(f.key), onSelect: () => (rules.value.fields = { ...rules.value.fields, [f.key]: rules.value.others === "review" ? "auto" : "review" }) })));
const setMode = (key: string, m: Mode) => (rules.value.fields = { ...rules.value.fields, [key]: m });
const drop = (key: string) => (rules.value.fields = Object.fromEntries(named.value.filter(([k]) => k !== key)));
/** A field can say itself which sources may fill it in. That counts before any rule here. */
const closed = computed(() => props.fields.filter((f) => f.sources.length && !f.sources.includes(props.source.kind)).map((f) => labelOf(f.key)));

// ── Fields it leads ──
const has = (key: string) => props.others.find((o) => o.rules.leads.includes(key))?.name;

// ── Its own fields ──
const paths = ref<{ path: string; sample: string }[]>([]);
const targets = computed(() => props.fields.map((f) => ({ value: f.key, label: labelOf(f.key) })));
const twice = computed(() => { const to = mapping.value.fields.map((f) => f.to); return new Set(to.filter((t, i) => to.indexOf(t) !== i)); });
const people = computed(() => (props.source.mapping.people ?? []).filter((p) => !forget.value.includes(p.name)));

const noType = computed(() => kinds.value === "some" && !rules.value.types.length);
const saving = ref(false);
async function save() {
  if (!dirty.value || noType.value || twice.value.size || saving.value) return false;
  saving.value = true;
  try {
    let taken: string[] = [];
    if (mappingChanged.value) await api(`/api/inventory/sources/${props.source.id}/mapping`, { method: "PUT", body: { fields: mapping.value.fields, forget: forget.value } });
    if (rulesChanged.value) taken = (await api<{ taken: string[] }>(`/api/inventory/sources/${props.source.id}/rules`, { method: "PUT", body: wanted.value })).taken;
    forget.value = [];
    toast.success($t("inventory.settings.sources.saved", { name: props.source.name }), taken.length ? { description: $t("inventory.settings.sources.taken", { names: taken.join(", ") }) } : undefined);
    emit("saved");
    return true;
  } catch {
    // Said already.
    return false;
  } finally {
    saving.value = false;
  }
}
// What was saved is what stands here from now on, also a customer or a field that the server left out because it is gone.
watch(() => props.source, (s) => {
  rules.value = copy(s.rules) as SourceRules;
  lines.value = linesOf(s.mapping as SourceMapping);
});
const leave = useLeaveGuard(dirty, save);
onBeforeRouteUpdate((to, from) => (to.query.source !== from.query.source || to.query.tab !== from.query.tab ? leave.ask() : true));
</script>

<template>
  <form @submit.prevent="save">
    <button type="button" class="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink" @click="emit('back')"><Icon name="chevron-left" :size="15" />{{ $t("inventory.settings.sources.all") }}</button>
    <h2 class="mb-4 font-display text-lg font-bold tracking-tight text-ink [overflow-wrap:anywhere]">{{ source.name }} <span class="ml-1 text-sm font-normal text-muted">{{ $t(`inventory.source.${source.kind}`) }}</span></h2>

    <SettingsSection :title="$t('inventory.settings.sources.reach.title')" :description="$t(`inventory.settings.sources.reach.${source.kind === 'agent' ? 'agent' : 'help'}`)">
      <WhoseInventories v-model="rules.customers" :all="[ANY_INVENTORY]" :customers="customers.filter((c) => !c.archived || rules.customers.includes(c.id))" :label="$t('inventory.settings.sources.reaches')" />
      <Field :label="$t('inventory.settings.sources.kinds')" :error="noType ? $t('inventory.settings.gives.noType') : null">
        <Segmented v-model="kinds" :options="[{ value: 'all', label: $t('inventory.settings.sources.everyKind') }, { value: 'some', label: $t('inventory.settings.sources.someKinds') }]" />
        <div v-if="kinds === 'some'" class="mt-1 flex flex-wrap gap-x-5 gap-y-2"><Checkbox v-for="t in ASSET_TYPES" :key="t" :model-value="rules.types.includes(t)" :label="$t(`inventory.settings.types.name.${t}`)" @update:model-value="(on: boolean) => (rules.types = flip<AssetType>(rules.types, t, on))" /></div>
      </Field>
      <PluginSync v-if="source.looks" v-model="rules.everyMinutes" :plugin="source.looks" />
    </SettingsSection>

    <SettingsSection :title="$t('inventory.settings.sources.may.title')" :description="$t('inventory.settings.sources.may.help')">
      <Field v-for="m in MAY" :key="m" :label="$t(`inventory.settings.sources.may.${m}`)" :help="$t(`inventory.settings.sources.may.${m}Help`)"><Segmented v-model="rules[m]" :options="modes" /></Field>
      <Field :label="$t('inventory.settings.sources.may.named')" :help="$t('inventory.settings.sources.may.namedHelp')">
        <ul v-if="named.length" class="divide-y divide-line rounded-md border border-line">
          <li v-for="[key, m] in named" :key="key" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
            <span class="min-w-32 flex-1 text-sm text-ink [overflow-wrap:anywhere]">{{ labelOf(key) }}</span>
            <Segmented size="xs" :model-value="m" :options="modes" :aria-label="labelOf(key)" @update:model-value="(v?: Mode) => v && setMode(key, v)" />
            <Button variant="ghost" size="xs" square icon="x" :aria-label="$t('inventory.settings.takeOff', { name: labelOf(key) })" @click="drop(key)" />
          </li>
        </ul>
        <div v-if="free.length"><Menu :items="free"><Button size="xs" icon="plus">{{ $t("inventory.settings.sources.may.add") }}</Button></Menu></div>
      </Field>
      <p v-if="closed.length" class="text-xs text-muted">{{ $t("inventory.settings.sources.may.closed", { fields: closed.join(", ") }) }}</p>
    </SettingsSection>

    <SettingsSection :title="$t('inventory.settings.sources.lead.title')" :description="$t('inventory.settings.sources.lead.help')">
      <Field :label="$t('inventory.settings.sources.leads')">
        <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-x-4 gap-y-2.5"><Checkbox v-for="f in fields" :key="f.key" :model-value="rules.leads.includes(f.key)" :label="labelOf(f.key)" :help="has(f.key) ? $t('inventory.settings.sources.lead.has', { source: has(f.key)! }) : undefined" @update:model-value="(on: boolean) => (rules.leads = flip(rules.leads, f.key, on))" /></div>
      </Field>
      <AfterField v-model="rules.staleDays" :label="$t('inventory.settings.sources.stale')" :help="$t('inventory.settings.sources.staleHelp')" :never="$t('inventory.settings.never')" :after="$t('inventory.settings.after')" span="days" :usual="30" :max="3650" />
    </SettingsSection>

    <SettingsSection :title="$t('inventory.settings.sources.mapping.title')" :description="$t('inventory.settings.sources.mapping.help')" stacked>
      <ul v-if="lines.length" class="flex flex-col gap-3">
        <li v-for="(l, i) in lines" :key="i" class="rounded-md border border-line p-3">
          <div class="grid items-start gap-3 @[34rem]/fields:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <SuggestField v-model="l.from" :label="$t('inventory.settings.sources.mapping.from')" :suggestions="paths.map((p) => p.path)" :maxlength="120" placeholder="support_group" input-class="font-mono text-xs" :help="paths.find((p) => p.path === l.from)?.sample ? $t('inventory.settings.sources.mapping.sample', { value: paths.find((p) => p.path === l.from)!.sample }) : undefined" />
            <Select v-model="l.to" :label="$t('inventory.settings.sources.mapping.to')" :options="targets" :placeholder="$t('inventory.settings.sources.mapping.choose')" :error="twice.has(l.to) ? $t('inventory.settings.sources.mapping.twice') : null" />
            <div class="flex gap-1 @[34rem]/fields:pt-6">
              <Button variant="ghost" size="sm" :aria-expanded="l.open" @click="l.open = !l.open">{{ $t("inventory.settings.sources.mapping.values") }}<span v-if="Object.keys(valuesOf(l.values)).length" class="ml-1 text-muted tabular-nums">{{ Object.keys(valuesOf(l.values)).length }}</span></Button>
              <Button variant="ghost" size="sm" square icon="trash-2" :aria-label="$t('inventory.settings.sources.mapping.remove', { name: l.from || String(i + 1) })" @click="lines.splice(i, 1)" />
            </div>
          </div>
          <TextArea v-if="l.open" v-model="l.values" class="mt-3" mono :rows="3" autosize :label="$t('inventory.settings.sources.mapping.valuesLabel')" :help="$t('inventory.settings.sources.mapping.valuesHelp')" placeholder="Prod = Production" />
        </li>
      </ul>
      <p v-else class="text-sm text-muted">{{ $t("inventory.settings.sources.mapping.none") }}</p>
      <div><Button size="sm" icon="plus" :disabled="lines.length >= 100" @click="lines.push({ from: '', to: '', values: '', open: false })">{{ $t("inventory.settings.sources.mapping.add") }}</Button></div>
      <Field v-if="people.length" :label="$t('inventory.settings.sources.mapping.people')" :help="$t('inventory.settings.sources.mapping.peopleHelp')">
        <ul class="flex flex-wrap gap-1.5">
          <li v-for="p in people" :key="p.name" class="inline-flex items-center gap-1 rounded-sm bg-sunken py-1 pr-1 pl-2 text-sm text-ink-2">{{ p.name }}<button type="button" class="grid size-6 place-items-center rounded-xs text-muted hover:bg-hover hover:text-ink" :aria-label="$t('inventory.form.takeOff', { name: p.name })" @click="forget.push(p.name)"><Icon name="x" :size="13" /></button></li>
        </ul>
      </Field>
    </SettingsSection>

    <SourceTry :source="source" :rules="wanted" :mapping="mapping" :customers="customers" :label-of="labelOf" @paths="paths = $event" />
    <SaveBar :dirty="dirty" :saving="saving" :disabled="noType || !!twice.size" />
    <LeaveDialog :guard="leave" />
  </form>
</template>
