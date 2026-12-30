<script setup lang="ts">
import { NuxtLink } from "#components";
import { Icon } from "@flawtrail/ui";
import { ANY_INVENTORY, OWN_INVENTORY } from "@flawtrail/core/inventory";
import type { InternalApi } from "nitropack/types";

// Every source and what it may do, one row each. A press opens its rules (?source=), so a source's own page can lead there.
type Sources = InternalApi["/api/inventory/settings/sources"]["get"];
type Source = Sources["items"][number];
const { data, refresh } = canFail(await useFetch("/api/inventory/settings/sources", { key: "inventory-settings-sources" }));
const route = useRoute();
const router = useRouter();
const chosen = computed(() => data.value?.items.find((s) => s.id === route.query.source && s.kind !== "manual" && s.kind !== "finding" && s.kind !== "engagement") ?? null);
const to = (s: Source) => (s.kind === "finding" || s.kind === "engagement" ? { query: { tab: "enrichment" } } : s.kind === "manual" ? null : { query: { tab: "sources", source: s.id } });
const back = () => void router.push({ query: { tab: "sources" } });

const ORDER = ["manual", "agent", "import", "plugin", "finding", "engagement"];
const items = computed(() => [...(data.value?.items ?? [])].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name)));
/** What comes from people has its name in the language of whoever reads it, and the rest what somebody called it. */
/** These are one source each, and are called what they are. */
const isOwn = (kind: Source["kind"]): kind is "manual" | "finding" | "engagement" => ["manual", "finding", "engagement"].includes(kind);
const nameOf = (s: Source) => (isOwn(s.kind) ? $t(`inventory.settings.sources.kind.${s.kind}`) : s.name);
/** These have a source as soon as they have given something. Until then the settings are there all the same. */
const missing = computed(() => (["finding", "engagement"] as const).filter((k) => !items.value.some((s) => s.kind === k)));
function whose(s: Source): string {
  const { customers } = s.rules;
  if (customers.includes(ANY_INVENTORY)) return $t("inventory.settings.everybody");
  const names = customers.map((c) => (c === OWN_INVENTORY ? $t("inventory.side.own") : (data.value!.customers.find((x) => x.id === c)?.name ?? ""))).filter(Boolean);
  if (!names.length) return $t("inventory.settings.sources.nobody");
  return names.length > 2 ? $t("inventory.settings.sources.customers", { count: names.length }) : names.join(", ");
}
const COLUMNS = ["creates", "sees", "exposure", "tags", "others"] as const;
/** A sign for each, so that the table has room for them in every language. What they mean is said above it. */
const SIGNS = { auto: { icon: "check", look: "text-success" }, review: { icon: "git-compare", look: "text-info" }, never: { icon: "minus", look: "text-muted" } } as const;
const mapped = (s: Source) => s.mapping.fields.length;
const extra = (s: Source) => Object.values(s.rules.fields).filter((m) => m !== s.rules.others).length;
/** Its key, how many lookups and so on are on the page of the plugin itself. */
const { can } = useMe();
const pluginAt = (s: Source) => (s.plugin && can("plugins.manage") ? `/settings/plugins/${s.plugin}` : "");
const withPlugins = computed(() => items.value.some(pluginAt));
const nameOfField = (key: string) => { const f = data.value!.fields.find((x) => x.key === key); return f?.label || sourceFieldName(key); };
</script>

<template>
  <LoadFailed v-if="!data" :title="$t('inventory.settings.failed')" :again="refresh" />
  <SourceRules v-else-if="chosen" :key="chosen.id" :source="chosen" :others="data.items.filter((s) => s.id !== chosen!.id)" :customers="data.customers" :fields="data.fields" @back="back" @saved="refresh" />
  <SettingsSection v-else :title="$t('inventory.settings.tabs.sources')" :description="$t('inventory.settings.sources.help')" stacked>
    <!-- Wide enough: sources against what they may do. -->
    <ul class="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2 @max-[50rem]/fields:hidden">
      <li v-for="(sign, m) in SIGNS" :key="m" class="flex items-center gap-1.5"><Icon :name="sign.icon" :size="14" :class="['shrink-0', sign.look]" />{{ $t(`inventory.settings.sources.mode.${m}`) }}</li>
    </ul>
    <table class="w-full table-fixed text-sm @max-[50rem]/fields:hidden" :aria-label="$t('inventory.settings.tabs.sources')">
      <thead>
        <tr class="border-b border-line text-left align-bottom text-xs text-muted">
          <th scope="col" class="w-[20%] pr-3 pb-2 font-medium">{{ $t("inventory.settings.sources.source") }}</th>
          <th scope="col" class="w-[15%] pr-3 pb-2 font-medium">{{ $t("inventory.settings.sources.reaches") }}</th>
          <th v-for="c in COLUMNS" :key="c" scope="col" class="pr-2 pb-2 text-center font-medium">{{ $t(`inventory.settings.sources.short.${c}`) }}</th>
          <th scope="col" class="w-[14%] pr-3 pb-2 font-medium">{{ $t("inventory.settings.sources.leads") }}</th>
          <th scope="col" class="w-[4.5rem] pb-2 font-medium">{{ $t("inventory.settings.sources.old") }}</th>
          <th v-if="withPlugins" scope="col" class="w-10 pb-2 @min-[62rem]/fields:w-28"><span class="sr-only">{{ $t("app.menu.settings") }}</span></th>
        </tr>
      </thead>
      <tbody class="divide-y divide-line">
        <tr v-for="s in items" :key="s.id" :class="['align-top', to(s) && 'cursor-pointer hover:bg-hover']" @click="to(s) && router.push(to(s)!)">
          <td class="py-2.5 pr-3">
            <NuxtLink v-if="to(s)" :to="to(s)!" aria-current-value="false" class="font-medium text-ink [overflow-wrap:anywhere] hover:underline" @click.stop>{{ nameOf(s) }}</NuxtLink>
            <span v-else class="font-medium text-ink [overflow-wrap:anywhere]">{{ nameOf(s) }}</span>
            <span v-if="!isOwn(s.kind)" class="block text-xs text-muted">{{ $t(`inventory.source.${s.kind}`) }}<template v-if="s.state === 'paused'">, {{ $t("inventory.settings.sources.paused") }}</template></span>
          </td>
          <template v-if="s.kind === 'finding' || s.kind === 'engagement'"><td :colspan="withPlugins ? 9 : 8" class="py-2.5 text-muted">{{ $t("inventory.settings.sources.inEnrichment") }}</td></template>
          <template v-else-if="s.kind === 'manual'"><td :colspan="withPlugins ? 9 : 8" class="py-2.5 text-muted">{{ $t("inventory.settings.sources.byHand") }}</td></template>
          <template v-else>
            <td class="py-2.5 pr-3 text-ink-2 [overflow-wrap:anywhere]">{{ whose(s) }}</td>
            <td v-for="c in COLUMNS" :key="c" class="py-2.5 pr-2 text-center">
              <span class="inline-flex h-5 items-center" :title="$t(`inventory.settings.sources.mode.${s.rules[c]}`)"><Icon :name="SIGNS[s.rules[c]].icon" :size="16" :class="SIGNS[s.rules[c]].look" /><span class="sr-only">{{ $t(`inventory.settings.sources.mode.${s.rules[c]}`) }}</span></span>
              <span v-if="c === 'others' && extra(s)" class="block text-xs text-muted">{{ $t("inventory.settings.sources.but", { count: extra(s) }) }}</span>
            </td>
            <td class="py-2.5 pr-2 text-ink-2 [overflow-wrap:anywhere]">{{ s.rules.leads.map(nameOfField).join(", ") || $t("inventory.settings.sources.none") }}<span v-if="mapped(s)" class="block text-xs text-muted">{{ $t("inventory.settings.sources.mapped", { count: mapped(s) }) }}</span></td>
            <td class="py-2.5 text-ink-2 tabular-nums">{{ s.rules.staleDays ? $t("inventory.settings.day", { count: s.rules.staleDays }) : $t("inventory.settings.never") }}</td>
            <td v-if="withPlugins" class="py-1.5 text-right"><LinkButton v-if="pluginAt(s)" :to="pluginAt(s)" size="sm" icon="settings" class="@max-[62rem]/fields:w-8 @max-[62rem]/fields:px-0" :title="$t('inventory.settings.sources.pluginOf', { name: nameOf(s) })" :aria-label="$t('inventory.settings.sources.pluginOf', { name: nameOf(s) })" @click.stop><span class="@max-[62rem]/fields:hidden">{{ $t("app.menu.settings") }}</span></LinkButton></td>
          </template>
        </tr>
        <tr v-for="k in missing" :key="k"><td class="py-2.5 pr-3 font-medium text-ink">{{ $t(`inventory.settings.sources.kind.${k}`) }}</td><td :colspan="withPlugins ? 9 : 8" class="py-2.5"><NuxtLink :to="{ query: { tab: 'enrichment' } }" class="sk-link">{{ $t("inventory.settings.sources.inEnrichment") }}</NuxtLink></td></tr>
      </tbody>
    </table>
    <!-- Not wide enough: source by source. -->
    <ul class="divide-y divide-line @min-[50rem]/fields:hidden">
      <li v-for="s in items" :key="s.id" class="flex items-center gap-2">
        <component :is="to(s) ? NuxtLink : 'div'" v-bind="to(s) ? { to: to(s), ariaCurrentValue: 'false' } : {}" :class="['flex min-w-0 flex-1 items-center gap-3 py-3', to(s) && 'hover:bg-hover']">
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ nameOf(s) }}</span>
            <span v-if="!isOwn(s.kind)" class="block text-xs text-muted">{{ $t(`inventory.source.${s.kind}`) }}<template v-if="to(s)">, {{ whose(s) }}</template><template v-if="s.state === 'paused'">, {{ $t("inventory.settings.sources.paused") }}</template></span>
            <span v-if="s.kind === 'manual'" class="mt-0.5 block text-xs text-muted">{{ $t("inventory.settings.sources.byHand") }}</span>
          </span>
          <Icon v-if="to(s)" name="chevron-right" :size="15" class="shrink-0 text-faint" />
        </component>
        <LinkButton v-if="pluginAt(s)" :to="pluginAt(s)" size="sm" square icon="settings" :aria-label="$t('inventory.settings.sources.pluginOf', { name: nameOf(s) })" />
      </li>
    </ul>
    <p class="text-sm text-muted">{{ $t("inventory.settings.sources.runs") }} <NuxtLink to="/inventory/sources" class="sk-link">{{ $t("inventory.settings.sources.toRuns") }}</NuxtLink></p>
  </SettingsSection>
</template>
