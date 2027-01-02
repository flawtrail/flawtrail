<script setup lang="ts">
import { Button, Checkbox, Dialog, ErrorText, Icon, LoadingText, Select, TextField } from "@flawtrail/ui";
import type { FoundParty } from "~/utils/parties";
import type { InputField } from "./InventoryFieldInput.vue";

// The answers that take more than a press: another value, which asset it is, and who somebody is.
const props = defineProps<{ q: Question | null; what: "other" | "asset" | "who"; asset: ReviewGroup["asset"]; customer: string; busy: boolean; error?: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ answer: [a: Answer] }>();

const { data: known, execute, error: noFields } = useFetch("/api/inventory/fields", { query: computed(() => ({ customer: props.customer })), immediate: false, watch: false });
const value = ref<unknown>(null);
const service = reactive({ name: "", product: "", version: "" });
const reach = reactive({ level: "", via: "" });
const picked = ref<AssetRow | null>(null);
const people = ref<Record<string, FoundParty | null>>({});
const remember = ref(false);
const field = computed<InputField | null>(() => {
  const q = props.q;
  if (q?.kind !== "value" || q.what === "tags") return null;
  const own = known.value?.fields.find((f) => f.key === q.what);
  return own ? { ...own, required: false } : { key: q.what, label: questionName(q), type: q.what === "system" ? "system" : "text", options: [], unit: q.unit, help: "", multiple: false, required: false };
});
watch(open, (on) => {
  if (!on || !props.q) return;
  const { q } = props;
  // What was suggested is often nearly right.
  value.value = q.who ? q.who.suggested.filter((w) => w.id) : q.what === "tags" ? fieldText(q.suggested) : q.what === "system" ? null : q.suggested;
  const s = (q.kind === "service" ? (q.suggested ?? {}) : {}) as Partial<typeof service>;
  Object.assign(service, { name: s.name ?? "", product: s.product ?? "", version: s.version ?? "" });
  const e = (q.kind === "exposure" ? (q.suggested ?? {}) : {}) as Partial<typeof reach>;
  Object.assign(reach, { level: e.level && e.level !== "unknown" ? e.level : "exposed", via: e.via ?? "" });
  picked.value = null;
  people.value = Object.fromEntries(q.unknown.map((n) => [n, null]));
  remember.value = false;
  if (props.what === "other" && q.kind === "value" && !known.value) void execute();
});
const levels = computed(() => (["exposed", "restricted", "internal"] as const).map((l) => ({ value: l, label: exposureLabel(l), icon: EXPOSURE_LOOK[l].icon })));
const chosen = computed(() => Object.entries(people.value).flatMap(([name, p]) => (p ? [{ name, ...(p.kind === "group" ? { group: p.id } : { user: p.id }) }] : [])));
const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
const answer = computed<Answer | null>(() => {
  const q = props.q;
  if (!q) return null;
  if (props.what === "asset") return picked.value && { do: "asset", assetId: picked.value.id };
  if (props.what === "who") return chosen.value.length ? { do: "match", people: chosen.value, remember: remember.value } : null;
  if (q.kind === "service") return { do: "correct", value: { ...service } };
  if (q.kind === "exposure") return { do: "correct", value: { level: reach.level, via: reach.level === "internal" ? "" : reach.via.trim() } };
  if (blank(value.value)) return null;
  if (q.what === "tags") return { do: "correct", value: String(value.value).split(",").map((t) => t.trim()).filter(Boolean) };
  if (field.value?.type === "person" || field.value?.type === "group") return { do: "correct", value: (value.value as { id: string; name: string; kind: string }[]).map((w) => (w.kind === "group" ? { group: w.id } : { person: w.id || w.name })) };
  return { do: "correct", value: value.value };
});
const title = computed(() => {
  const q = props.q;
  if (!q) return "";
  if (props.what === "asset") return $t("inventory.review.asset.title", { name: q.report?.value ?? q.what });
  return props.what === "who" ? $t("inventory.review.who.title") : $t("inventory.review.other.title", { name: questionName(q) });
});
</script>

<template>
  <Dialog v-model:open="open" size="sm" :title="title" :description="$t(`inventory.review.${what}.help`)">
    <form v-if="q" id="answer-form" class="flex flex-col gap-4" @submit.prevent="answer && emit('answer', answer)">
      <p v-if="asset && what !== 'asset'" class="-mt-1"><AssetName :asset="asset" /></p>
      <template v-if="what === 'asset'">
        <p v-if="picked" class="flex items-center justify-between gap-3 rounded-md border border-line bg-sunken px-3 py-2"><AssetName :asset="picked" /><button type="button" class="grid size-7 shrink-0 place-items-center rounded-xs text-muted hover:bg-hover hover:text-ink" :aria-label="$t('inventory.form.takeOff', { name: picked.key })" @click="picked = null"><Icon name="x" :size="14" /></button></p>
        <AssetPicker v-else :customer="customer" @pick="(a) => (picked = a)" />
      </template>
      <template v-else-if="what === 'who'">
        <div v-for="name in q.unknown" :key="name" class="min-w-0">
          <p class="mb-1.5 text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ $t("inventory.review.who.name", { name }) }}</p>
          <p v-if="people[name]" class="inline-flex max-w-full items-center gap-1.5 rounded-sm bg-sunken py-1 pr-1 pl-2 text-sm">
            <PersonAvatar :person="people[name]!" :size="18" /><span class="min-w-0 truncate">{{ people[name]!.name }}</span>
            <button type="button" class="grid size-6 place-items-center rounded-xs text-muted hover:bg-hover hover:text-ink" :aria-label="$t('inventory.form.takeOff', { name: people[name]!.name })" @click="people[name] = null"><Icon name="x" :size="13" /></button>
          </p>
          <PartySearch v-else :label="$t('inventory.review.who.name', { name })" :placeholder="$t(q.type === 'group' ? 'inventory.form.findGroup' : 'inventory.form.findWho')" :only="q.type === 'group' ? 'groups' : undefined" :customer="customer" :except="[]" @pick="(p: FoundParty) => (people[name] = p)" />
        </div>
        <Checkbox v-model="remember" :label="$t('inventory.review.who.remember', { source: q.source?.name ?? '' })" :help="q.alike ? $t('inventory.review.who.alike', { count: q.alike }) : undefined" />
      </template>
      <template v-else-if="q.kind === 'service'">
        <TextField v-model="service.name" :label="$t('inventory.review.other.service')" :maxlength="100" placeholder="https" autofocus translate="no" />
        <TextField v-model="service.product" :label="$t('inventory.review.other.product')" :maxlength="200" placeholder="nginx" translate="no" />
        <TextField v-model="service.version" :label="$t('inventory.review.other.version')" :maxlength="100" placeholder="1.28.0" />
      </template>
      <template v-else-if="q.kind === 'exposure'">
        <Select v-model="reach.level" :label="$t('inventory.list.exposure')" :options="levels" />
        <TextField v-if="reach.level !== 'internal'" v-model="reach.via" :label="$t('inventory.form.via')" :help="$t('inventory.form.viaHelp')" placeholder="portal.example.com" input-class="font-mono" />
      </template>
      <TextField v-else-if="q.what === 'tags'" :model-value="String(value ?? '')" :label="$t('inventory.facts.tags')" :help="$t('inventory.form.commas')" autofocus @update:model-value="(v) => (value = v)" />
      <ErrorText v-else-if="noFields">{{ $t("app.error.failed") }}</ErrorText>
      <InventoryFieldInput v-else-if="known && field" v-model="value" :field="field" :customer="customer === 'own' ? null : customer" :systems="known.systems" />
      <LoadingText v-else>{{ $t("app.filter.loading") }}</LoadingText>
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" type="submit" form="answer-form" :loading="busy" :disabled="!answer">{{ $t(`inventory.review.${what}.save`) }}</Button>
    </template>
  </Dialog>
</template>
