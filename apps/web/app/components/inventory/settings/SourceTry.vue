<script setup lang="ts">
import { Button, ErrorText, Icon, Select, TextArea, TextField } from "@flawtrail/ui";
import { ANY_INVENTORY, ASSET_TYPES, OWN_INVENTORY, type AssetType, type SourceRules } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// What would happen with one record, with the rules and the mapping as they stand in the form. Nothing is saved.
type Said = InternalApi["/api/inventory/sources/:id/try"]["post"];
const props = defineProps<{
  source: { id: string; name: string };
  rules: SourceRules;
  mapping: { fields: { from: string; to: string; values: Record<string, string> }[] };
  customers: { id: string; name: string; archived: boolean }[];
  labelOf: (key: string) => string;
}>();
const emit = defineEmits<{ paths: [paths: { path: string; sample: string }[]] }>();

/** Only those it reaches: for the others there is nothing to try. */
const reached = computed(() => [{ value: OWN_INVENTORY, label: $t("inventory.side.own") }, ...props.customers.filter((c) => !c.archived).map((c) => ({ value: c.id, label: c.name }))].filter((c) => props.rules.customers.includes(ANY_INVENTORY) || props.rules.customers.includes(c.value)));
const customer = ref("");
watch(reached, (now) => now.some((c) => c.value === customer.value) || (customer.value = now.find((c) => c.value !== OWN_INVENTORY)?.value ?? now[0]?.value ?? ""), { immediate: true });
const record = ref("");
const type = ref<AssetType | "">("");
const value = ref("");
const said = ref<Said | null>(null);
const error = ref("");
const busy = ref<"pasted" | "newest" | null>(null);
async function run(what: "pasted" | "newest") {
  if (busy.value || (what === "pasted" && !record.value.trim())) return;
  busy.value = what;
  error.value = "";
  try {
    const r = await api<Said>(`/api/inventory/sources/${props.source.id}/try`, {
      method: "POST", quiet: true,
      body: { customer: customer.value, rules: props.rules, mapping: props.mapping, ...(what === "pasted" && { record: record.value, ...(type.value && value.value.trim() && { about: { type: type.value, value: value.value.trim() } }) }) },
    });
    said.value = r;
    emit("paths", r.paths);
  } catch (e) {
    said.value = null;
    error.value = errorMessage(e);
  } finally {
    busy.value = null;
  }
}
// An answer is about the rules as they were. It goes as soon as they change.
watch(() => JSON.stringify([props.rules, props.mapping, customer.value]), () => (said.value = null));
const say = (field: string, v: unknown) => (field === "exposure" ? exposureLabel(String(v)) : fieldText(v) || $t("inventory.changes.nothing"));
const waiting = (w: Said["would"][number]["waits"][number]) => {
  if (w.kind === "value") return $t("inventory.settings.sources.try.waitsValue", { field: props.labelOf(w.what), value: say(w.what, w.says) });
  if (w.kind === "service" || w.kind === "relation") return $t(`inventory.settings.sources.try.waits.${w.kind}`, { what: w.what });
  if (w.kind === "exposure") return $t("inventory.settings.sources.try.waits.exposure", { what: w.what in EXPOSURE_LOOK ? exposureLabel(w.what) : w.what });
  return $t(w.kind === "retire" ? "inventory.settings.sources.try.waits.retire" : "inventory.settings.sources.try.waits.new");
};
const RESULT_ICONS: Record<string, string> = { created: "plus", enriched: "pencil-line", unchanged: "equal", review: "git-compare", rejected: "x" };
</script>

<template>
  <SettingsSection :title="$t('inventory.settings.sources.try.title')" :description="$t('inventory.settings.sources.try.help')" stacked>
    <p v-if="!reached.length" class="text-sm text-muted">{{ $t("inventory.settings.sources.try.nobody") }}</p>
    <template v-else>
      <div class="grid items-start gap-4 @[44rem]/fields:grid-cols-2">
        <TextArea v-model="record" mono :rows="8" :label="$t('inventory.settings.sources.try.record')" :help="$t('inventory.settings.sources.try.recordHelp')" placeholder='{ "type": "ip", "value": "10.42.16.24", "os": "Debian 13" }' />
        <div class="flex flex-col gap-4">
          <Select v-model="customer" :label="$t('inventory.side.customer')" :options="reached" />
          <div class="grid grid-cols-2 items-start gap-3">
            <Select v-model="type" :label="$t('inventory.settings.sources.try.about')" :options="[{ value: '', label: $t('inventory.settings.sources.try.itSays') }, ...ASSET_TYPES.map((t) => ({ value: t, label: $t(`inventory.types.${t}`) }))]" />
            <TextField v-if="type" v-model="value" :label="$t(`inventory.form.value.${type}`)" input-class="font-mono" />
          </div>
          <div class="flex flex-wrap gap-2">
            <Button icon="play" :loading="busy === 'pasted'" :disabled="!record.trim()" @click="run('pasted')">{{ $t("inventory.settings.sources.try.run") }}</Button>
            <Button variant="ghost" icon="history" :loading="busy === 'newest'" @click="run('newest')">{{ $t("inventory.settings.sources.try.newest") }}</Button>
          </div>
        </div>
      </div>
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <div aria-live="polite" class="flex flex-col gap-4">
        <section v-for="(r, i) in said?.results ?? []" :key="i" class="rounded-md border border-line bg-sunken p-4">
          <h3 class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink"><Icon :name="RESULT_ICONS[r.result] ?? 'circle'" :size="15" class="shrink-0 text-muted" /><span class="font-mono [overflow-wrap:anywhere]">{{ r.what }}</span><span class="font-normal text-ink-2">{{ $t(`inventory.settings.sources.try.result.${r.result}`) }}</span></h3>
          <ul v-if="r.why.length" class="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-ink-2"><li v-for="w in r.why" :key="w">{{ w }}</li></ul>
          <template v-if="said!.would[i]">
            <table v-if="said!.would[i]!.values.length" class="mt-3 w-full table-fixed text-sm" :aria-label="$t('inventory.settings.sources.try.values')">
              <thead><tr class="border-b border-line text-left text-xs text-muted"><th scope="col" class="w-1/4 pr-3 pb-1.5 font-medium">{{ $t("inventory.settings.fields.field") }}</th><th scope="col" class="pr-3 pb-1.5 font-medium">{{ $t("inventory.settings.sources.try.says") }}</th><th scope="col" class="pr-3 pb-1.5 font-medium max-sm:hidden">{{ $t("inventory.settings.sources.try.before") }}</th><th scope="col" class="pb-1.5 font-medium">{{ $t("inventory.settings.sources.try.after") }}</th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="v in said!.would[i]!.values" :key="v.field" class="align-top [&>*]:py-1.5 [&>*]:pr-3 [&>*]:[overflow-wrap:anywhere]">
                  <th scope="row" class="text-left font-medium text-ink">{{ labelOf(v.field) }}</th><td class="text-ink-2">{{ say(v.field, v.says) }}</td><td class="text-muted max-sm:hidden">{{ say(v.field, v.before) }}</td><td :class="sameSetting(v.before, v.after) ? 'text-muted' : 'font-medium text-ink'">{{ say(v.field, v.after) }}</td>
                </tr>
              </tbody>
            </table>
            <dl class="mt-3 grid gap-1.5 text-sm text-ink-2">
              <div v-if="said!.would[i]!.services.length"><dt class="inline font-medium text-ink">{{ $t("inventory.list.ports") }}:</dt> <dd class="inline font-mono text-xs">{{ said!.would[i]!.services.join(", ") }}</dd></div>
              <div v-if="said!.would[i]!.exposures.length"><dt class="inline font-medium text-ink">{{ $t("inventory.list.exposure") }}:</dt> <dd class="inline">{{ said!.would[i]!.exposures.map((e) => [exposureLabel(e.level), e.via].filter(Boolean).join(", ")).join("; ") }}</dd></div>
              <div v-if="said!.would[i]!.waits.length"><dt class="font-medium text-ink">{{ $t("inventory.settings.sources.try.decides") }}</dt><dd><ul class="mt-0.5 list-disc pl-5"><li v-for="(w, n) in said!.would[i]!.waits" :key="n">{{ waiting(w) }}</li></ul></dd></div>
            </dl>
          </template>
        </section>
        <p v-if="said?.mapped.length" class="text-sm text-muted">{{ $t("inventory.settings.sources.try.mapped") }} {{ said.mapped.map((m) => `${m.from} = ${m.value}`).join("; ") }}</p>
      </div>
    </template>
  </SettingsSection>
</template>
