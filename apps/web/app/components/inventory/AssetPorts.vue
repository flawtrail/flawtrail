<script setup lang="ts">
import { EmptyState, Icon } from "@flawtrail/ui";

// The services of an address. A row opens to what is known about it: the names it answers to, its certificate, the
// protocols it speaks, its pages, and what people wrote about it.
const props = defineProps<{ asset: AssetDetail }>();
const route = useRoute();
const router = useRouter();
const name = (s: AssetService) => `${s.port}/${s.transport}`;
/** In the address, so that a link can lead to one service. */
const opened = computed(() => (typeof route.query.port === "string" ? route.query.port.split(",") : []));
const isOpen = (s: AssetService) => opened.value.includes(name(s));
function flip(s: AssetService) {
  const now = isOpen(s) ? opened.value.filter((p) => p !== name(s)) : [...opened.value, name(s)];
  void router.replace({ query: { ...route.query, port: now.join(",") || undefined } });
}
function press(e: MouseEvent, s: AssetService) {
  if (window.getSelection()?.toString() || (e.target as HTMLElement).closest("a,button")) return;
  flip(s);
}
const STATES: Record<string, { dot: string; text: string }> = { open: { dot: "bg-success", text: "text-success" }, filtered: { dot: "bg-warning", text: "text-warning" }, closed: { dot: "bg-line-strong", text: "text-muted" }, missing: { dot: "bg-line-strong", text: "text-muted" } };
const open = computed(() => props.asset.services.filter((s) => s.state === "open"));
const by = computed(() => ["tcp", "udp", "sctp"].map((t) => ({ t, n: open.value.filter((s) => s.transport === t).length })).filter((x) => x.n));
const software = (s: AssetService) => softwareOf(s) || (s.software ?? []).map((x) => softwareOf({ product: x.product ?? "", version: x.version ?? "" })).join(", ");
const { customer } = useInventory();
/** The other assets with this service, or this software. */
const alike = (q: ListQuery) => listPath({ customer: customer.value ?? undefined, ...q });
const from = (s: AssetService) => sourceLabel({ kind: s.sourceKind, name: s.source });
</script>

<template>
  <EmptyState v-if="!asset.services.length" icon="plug" :title="$t('inventory.ports.none')" :description="$t('inventory.ports.noneHelp')" />
  <div v-else>
    <div class="max-w-full overflow-x-auto">
      <table class="sk-table sk-directory min-w-[34rem] table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.asset.tabs.ports')">
        <thead>
          <tr>
            <th class="w-10 !pr-0"><span class="sr-only">{{ $t("inventory.list.more") }}</span></th>
            <th class="w-24 !pl-1">{{ $t("inventory.ports.port") }}</th>
            <th class="w-28">{{ $t("inventory.ports.state") }}</th>
            <th class="w-[17%]">{{ $t("inventory.ports.service") }}</th>
            <th>{{ $t("inventory.ports.software") }}</th>
            <th class="w-28 @max-[48rem]/page:hidden">{{ $t("inventory.ports.source") }}</th>
            <th class="w-28">{{ $t("inventory.list.lastSeen") }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="s in asset.services" :key="s.id">
            <tr :class="['cursor-pointer hover:bg-hover', isOpen(s) && 'bg-hover [&>td]:!border-b-0']" @click="press($event, s)">
              <td class="!pr-0"><button type="button" class="grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink" :aria-expanded="isOpen(s)" :aria-label="$t('inventory.ports.show', { port: name(s) })" @click="flip(s)"><Icon name="chevron-right" :size="14" :class="['transition-transform', isOpen(s) && 'rotate-90']" /></button></td>
              <td class="!pl-1 font-mono text-[0.78125rem] font-medium text-ink">{{ name(s) }}</td>
              <td><span :class="['inline-flex items-center gap-2', STATES[s.state]?.text]"><span :class="['size-[7px] shrink-0 rounded-full', STATES[s.state]?.dot]" aria-hidden="true" /><span class="truncate">{{ $t(`inventory.ports.${s.state as "open"}`) }}</span></span></td>
              <td class="max-w-0 truncate text-ink"><NuxtLink v-if="s.name" :to="alike({ service: inFilter([serviceName(s.name)]) })" class="leading-6 hover:underline" :title="$t('inventory.asset.same', { what: $t('inventory.ports.service') })">{{ serviceName(s.name) }}</NuxtLink></td>
              <td class="max-w-0 truncate text-ink-2" :title="software(s)"><NuxtLink v-if="softwareOf(s)" :to="alike({ software: inFilter([softwareOf(s)]) })" class="leading-6 hover:underline" :title="$t('inventory.asset.same', { what: $t('inventory.ports.software') })">{{ softwareOf(s) }}</NuxtLink><template v-else>{{ software(s) }}</template></td>
              <td class="max-w-0 truncate text-muted @max-[48rem]/page:hidden" :title="s.source">{{ from(s) }}</td>
              <td class="whitespace-nowrap text-muted" :title="fullDate(s.lastSeenAt)">{{ timeAgo(s.lastSeenAt) }}<OldMark v-if="s.stale" class="ml-1.5 align-[-0.15em]" /></td>
            </tr>
            <tr v-if="isOpen(s)" class="bg-hover"><td colspan="7" class="!h-auto !pt-0 !pr-4 !pb-4 !pl-11"><AssetService :asset="asset" :service="s" /></td></tr>
          </template>
        </tbody>
      </table>
    </div>
    <p class="pt-3 text-sm text-muted tabular-nums">{{ $t("inventory.ports.total", { count: open.length }) }}<span v-if="by.length > 1" class="ml-3">{{ by.map((x) => $t("inventory.ports.ofKind", { count: x.n, transport: x.t.toUpperCase() })).join(", ") }}</span></p>
  </div>
</template>
