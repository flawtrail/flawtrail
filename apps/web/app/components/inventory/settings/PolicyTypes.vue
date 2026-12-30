<script setup lang="ts">
import { Icon, Switch } from "@flawtrail/ui";
import { ASSET_TYPES, ENVIRONMENT_FIELD, LIST_COLUMNS, OWNER_FIELD, TEAM_FIELD, THING_TYPES, appliesTo, type AssetType, type PolicyPart, type ThingType } from "@flawtrail/core/inventory";

// The kinds of asset, one at a time: whether the inventory shows them, when one counts as old, and what a list and a page show of it.
const { data, draft, customer } = useInventorySettings();
const route = useRoute();
const router = useRouter();
const type = computed({
  get: () => THING_TYPES.find((t) => t === route.query.type) ?? "ip",
  set: (t: ThingType) => void router.replace({ query: { ...route.query, type: t === "ip" ? undefined : t } }),
});
const part = computed<PolicyPart>(() => `types.${type.value}`);
const at = usePolicyPart(() => `types.${type.value}` as const);
const partOfType = (t: ThingType) => draft.value[`types.${t}`];
const isOwn = (t: ThingType) => !!customer.value && !sameSetting(partOfType(t), data.value.usual[`types.${t}`]);
const isAsset = computed(() => (ASSET_TYPES as readonly string[]).includes(type.value));

/** The three lists. Hosts and devices stand among the addresses, in the same columns. */
const LISTED: Partial<Record<ThingType, "hosts" | "domains" | "applications">> = { ip: "hosts", domain: "domains", application: "applications" };
const list = computed(() => LISTED[type.value]);
const NAMED: string[] = [ENVIRONMENT_FIELD, OWNER_FIELD, TEAM_FIELD];
const own = computed(() => data.value.fields.filter((f) => appliesTo(f as { appliesTo: AssetType[] }, type.value)));
const COLUMN_NAMES: Record<(typeof LIST_COLUMNS)[number], () => string> = {
  hostname: () => $t("inventory.facts.hostname"), exposure: () => $t("inventory.list.exposure"), owner: () => $t("inventory.facts.owner"), tags: () => $t("inventory.facts.tags"), lastSeen: () => $t("inventory.list.lastSeen"),
  environment: () => $t("inventory.facts.environment"), system: () => $t("inventory.facts.system"), provider: () => $t("inventory.facts.provider"), region: () => $t("inventory.facts.region"), asn: () => $t("inventory.facts.asn"), country: () => $t("inventory.facts.country"),
  os: () => $t("inventory.facts.os"), ports: () => $t("inventory.list.ports"), screenshot: () => $t("inventory.list.screenshot"), firstSeen: () => $t("inventory.asset.firstSeen"),
};
const columns = computed(() => [
  ...LIST_COLUMNS.filter((c) => list.value === "hosts" || !["hostname", "os", "ports"].includes(c)).map((c) => ({ value: c as string, label: COLUMN_NAMES[c]() })),
  ...own.value.filter((f) => !NAMED.includes(f.key)).map((f) => ({ value: `field:${f.key}`, label: f.label })),
]);
/** What an asset of this kind has at the top of its page, besides the fields. */
const FACTS_OF: Partial<Record<ThingType, (keyof typeof COLUMN_NAMES)[]>> = { ip: ["system", "hostname", "provider", "region", "asn", "country", "os"], host: ["system", "hostname", "os"], device: ["system", "hostname", "os"], domain: ["system", "provider"], application: ["system", "provider"], network: ["system", "provider", "region"] };
const facts = computed(() => [...(FACTS_OF[type.value] ?? []).map((c) => ({ value: c as string, label: COLUMN_NAMES[c]() })), ...own.value.map((f) => ({ value: f.key, label: f.label }))]);
</script>

<template>
  <div class="grid gap-5 @[44rem]/page:grid-cols-[12rem_minmax(0,1fr)] @[44rem]/page:gap-6">
    <nav :aria-label="$t('inventory.settings.tabs.types')">
      <ul class="flex gap-0.5 max-[60rem]:flex-wrap @[44rem]/page:flex-col">
        <li v-for="t in THING_TYPES" :key="t">
          <button type="button" :aria-current="t === type ? 'true' : undefined" :class="['flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm transition-colors', t === type ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover']" @click="type = t">
            <span class="min-w-0 flex-1 truncate font-medium">{{ $t(`inventory.settings.types.name.${t}`) }}</span>
            <span v-if="isOwn(t)" class="shrink-0 text-muted" :title="$t('inventory.settings.own', { customer: customer!.name })"><Icon name="building-2" :size="13" /><span class="sr-only">{{ $t("inventory.settings.own", { customer: customer!.name }) }}</span></span>
            <span v-if="!partOfType(t).shown" class="shrink-0 text-muted" :title="$t('inventory.settings.types.leftOut')"><Icon name="eye-off" :size="13" /><span class="sr-only">{{ $t("inventory.settings.types.leftOut") }}</span></span>
          </button>
        </li>
      </ul>
    </nav>
    <PolicySection :key="type" :part="part" :title="$t(`inventory.settings.types.name.${type}`)" :description="$t(`inventory.settings.types.about.${type}`)">
      <Switch v-model="at.shown" size="md" :label="$t('inventory.settings.types.shown')" :help="$t(isAsset ? 'inventory.settings.types.shownHelp' : 'inventory.settings.types.shownPart')" />
      <AfterField v-model="at.staleDays" :label="$t('inventory.settings.types.stale')" :help="$t('inventory.settings.types.staleHelp')" :never="$t('inventory.settings.never')" :after="$t('inventory.settings.after')" span="days" :usual="30" :max="3650" />
      <template v-if="isAsset">
        <AfterField v-model="at.archiveDays" :label="$t('inventory.settings.types.archive')" :help="$t('inventory.settings.types.archiveHelp')" :never="$t('inventory.settings.never')" :after="$t('inventory.settings.after')" span="days" :usual="180" :max="3650" />
        <OrderedChoices v-if="list" v-model="at.columns" :label="$t(`inventory.settings.types.columns.${list}`)" :help="$t('inventory.settings.types.columnsHelp')" :choices="columns" :add="$t('inventory.settings.types.addColumn')" :max="12" />
        <OrderedChoices v-model="at.details" :label="$t('inventory.settings.types.details')" :help="$t('inventory.settings.types.detailsHelp')" :choices="facts" :add="$t('inventory.settings.types.addDetail')" />
      </template>
    </PolicySection>
  </div>
</template>
