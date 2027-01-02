<script setup lang="ts">
import { TOKEN_RIGHTS, type TokenRight } from "@flawtrail/core";

// What a new API key can do and where it works, side by side: permissions, and
// all engagements or selected ones. Whose asset inventory comes along with a permission for it.

const props = withDefaults(
  defineProps<{
    /** Who owns the agent. Null: the key is the reader's own. */
    owner?: string | null;
    /** The key is the reader's own. */
    own?: boolean;
    /** Those to select from. Null: not here yet. */
    engagements: KeyEngagement[] | null;
    /** The permissions there are to choose. */
    offered?: readonly TokenRight[];
    /** Why it can't be allowed to create engagements. */
    cantCreate?: string;
    /** Why it can't be allowed to edit report themes. */
    cantDesign?: string;
    /** Whose asset inventory there is to select from. Null: not here yet. */
    inventories: InventoryChoices | null;
    /** Why it can't add to the asset inventory, or read it. */
    cantInventory?: { inventory: string; inventory_read: string };
    /** Why it can't open all engagements. */
    cantAll?: string;
  }>(),
  { owner: null, offered: () => TOKEN_RIGHTS, cantCreate: "", cantDesign: "", cantInventory: () => ({ inventory: "", inventory_read: "" }), cantAll: "" },
);
const choice = defineModel<KeyChoice>({ required: true });
const change = (c: Partial<KeyChoice>) => (choice.value = { ...choice.value, ...c });

const allow = (r: TokenRight, on: boolean) => change({ rights: on ? [...choice.value.rights, r] : choice.value.rights.filter((x) => x !== r) });
/** Why this one can't be chosen. */
const cant = (r: TokenRight) => (r === "engagements" ? props.cantCreate : r === "themes" ? props.cantDesign : r === "inventory" || r === "inventory_read" ? props.cantInventory[r] : "");
const inInventory = computed(() => INVENTORY_RIGHTS.filter((r) => choice.value.rights.includes(r) && !cant(r)));
const helpOf = (r: TokenRight) => {
  if (cant(r)) return cant(r);
  if (r === "engagements") return props.own ? $t("settings.keys.ownEngagementsHelp") : $t("settings.keys.engagementsHelp", { name: props.owner ?? "" });
  return $t(r === "findings" && props.own ? "settings.keys.ownFindingsHelp" : `settings.keys.${r}Help`);
};

const reach = computed({ get: () => (choice.value.all ? "all" : "some"), set: (v: "all" | "some") => change({ all: v === "all" }) });
const REACH = computed(() => [
  { label: $t("settings.keys.all"), value: "all" as const },
  { label: $t("settings.keys.some"), value: "some" as const },
]);
const pick = (id: string, on: boolean) => change({ picked: on ? [...choice.value.picked, id] : choice.value.picked.filter((x) => x !== id) });
const find = ref("");
const shown = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  return (props.engagements ?? []).filter((e) => words.every((w) => `${e.code} ${e.title} ${e.customer ?? ""}`.toLowerCase().includes(w)));
});
const about = (e: KeyEngagement) => [e.code, e.customer, e.onTeam && $t("settings.keys.onTeam"), e.keptFromAi && $t("settings.keys.keptFromAi")].filter(Boolean).join(", ");
/** Those it wouldn't get to without this: a person decides that here. */
const keptFromAi = computed(() => (choice.value.all ? [] : (props.engagements ?? []).filter((e) => e.keptFromAi && !e.onTeam && choice.value.picked.includes(e.id)).map((e) => e.code)));
</script>

<template>
  <div class="grid gap-5 sm:grid-cols-2">
    <fieldset class="min-w-0">
      <legend class="sk-label mb-1.5">{{ $t("settings.keys.permissions") }}</legend>
      <div class="divide-y divide-line rounded-xl border border-line">
        <Checkbox :model-value="true" disabled :label="$t('settings.keys.read')" :help="$t('settings.keys.readHelp')" class="px-3.5 py-2.5" />
        <Checkbox
          v-for="r in offered"
          :key="r"
          :model-value="choice.rights.includes(r)"
          :disabled="!!cant(r)"
          :label="$t(`settings.keys.${r}`)"
          :help="helpOf(r)"
          class="px-3.5 py-2.5"
          @update:model-value="(on) => allow(r, on)"
        />
      </div>
    </fieldset>

    <div class="flex min-w-0 flex-col gap-5">
      <fieldset class="flex min-w-0 flex-1 flex-col">
        <legend class="sk-label mb-1.5">{{ $t("settings.keys.where") }}</legend>
        <Segmented v-model="reach" full :options="REACH" :aria-label="$t('settings.keys.where')" />
        <template v-if="choice.all">
          <Notice v-if="cantAll" class="mt-2.5">{{ cantAll }}</Notice>
          <p v-else class="mt-2.5 text-sm text-ink-2">{{ own ? $t("settings.keys.ownAllHelp") : $t("settings.keys.allHelp", { name: owner ?? "" }) }}</p>
        </template>
        <div v-else class="mt-2.5 flex min-h-0 flex-1 flex-col rounded-xl border border-line">
          <div v-if="(engagements?.length ?? 0) > 6" class="border-b border-line p-2">
            <TextField v-model="find" icon="search" :placeholder="$t('settings.keys.find')" :aria-label="$t('settings.keys.find')" />
          </div>
          <!-- As tall as what is beside it, and on a phone short enough to get past. -->
          <div class="min-h-24 flex-1 divide-y divide-line overflow-y-auto max-sm:max-h-64 sm:basis-0">
            <Checkbox v-for="e in shown" :key="e.id" :model-value="choice.picked.includes(e.id)" :label="e.title" :help="about(e)" class="px-3.5 py-2.5" @update:model-value="(on) => pick(e.id, on)" />
            <LoadingText v-if="!engagements" class="px-3.5 py-3" />
            <p v-else-if="!shown.length" class="px-3.5 py-3 text-sm text-muted">{{ engagements.length ? $t("settings.keys.noMatch") : own ? $t("settings.keys.ownNoneYet") : $t("settings.keys.noneYet") }}</p>
          </div>
        </div>
      </fieldset>
      <KeyInventories v-if="inInventory.length" :model-value="choice.inventories" :choices="inventories" :blind="!inInventory.includes('inventory_read')" @update:model-value="(inventories) => change({ inventories })" />
    </div>
  </div>
  <Notice v-if="keptFromAi.length">{{ $t(own ? "settings.keys.ownKeptFromAiAbout" : "settings.keys.keptFromAiAbout", { codes: formatList(keptFromAi) }) }}</Notice>
</template>
