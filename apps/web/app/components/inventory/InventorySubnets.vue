<script setup lang="ts">
import { capacity, parseNetwork } from "@flawtrail/core/inventory";
import { EmptyState, LoadingText } from "@flawtrail/ui";

// The networks right under the one that is chosen, or the ones at the top, with how much of each is known.
const props = defineProps<{ query: ListQuery }>();
const { side, customer } = useInventory();

const { data, error, refresh, pending } = canFail(
  await useFetch("/api/inventory/networks", { query: computed(() => ({ customer: customer.value ?? "own", space: props.query.space ?? "", net: props.query.net ?? "" })), immediate: !!props.query.net, watch: false, default: () => ({ items: [] as NetNode[] }) }),
);
watch(() => [customer.value, props.query.space, props.query.net], () => props.query.net && refresh());
const o = computed(() => side.value.overview);
const items = computed(() => {
  if (props.query.net) return (data.value?.items ?? []).map((n) => ({ ...n, space: props.query.space!, where: "" }));
  const spaces = [...(o.value?.spaces ?? []), ...(o.value?.public.id ? [{ id: o.value.public.id, name: $t("inventory.side.public"), nets: o.value.public.nets }] : [])].filter((s) => !props.query.space || s.id === props.query.space);
  return spaces.flatMap((s) => s.nets.map((n) => ({ ...n, space: s.id, where: spaces.length > 1 ? s.name : "" })));
});
const to = (n: { space: string; net: string }) => listPath({ customer: customer.value ?? undefined, space: n.space, net: n.net });
const room = (net: string) => capacity(parseNetwork(net)!);
const share = (n: { net: string; count: number }) => Math.min(100, (n.count / Number(room(n.net))) * 100);
</script>

<template>
  <LoadFailed v-if="error" :title="$t('inventory.list.failed')" :again="refresh" />
  <LoadingText v-else-if="pending && query.net && !items.length">{{ $t("app.filter.loading") }}</LoadingText>
  <EmptyState v-else-if="!items.length" icon="network" :title="$t('inventory.subnets.none')" :description="$t('inventory.subnets.noneHelp')" />
  <table v-else class="sk-table sk-directory table-fixed [--sk-row-height:2.75rem]" :aria-label="$t('inventory.list.tabs.subnets')">
    <thead>
      <tr>
        <th>{{ $t("inventory.subnets.network") }}</th>
        <th class="w-[34%] text-right max-sm:w-24">{{ $t("inventory.subnets.known") }}</th>
        <th class="w-32 text-right max-sm:hidden">{{ $t("inventory.subnets.room") }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="n in items" :key="`${n.space} ${n.net}`" :data-href="to(n)" @click="navigateTo(to(n))">
        <td class="max-w-0"><NuxtLink :to="to(n)" class="flex min-w-0 items-baseline gap-3" @click.stop><span class="shrink-0 font-mono text-[0.78125rem] font-medium text-ink">{{ n.net }}</span><span class="truncate text-muted">{{ [n.name, n.where].filter(Boolean).join(", ") }}</span></NuxtLink></td>
        <td>
          <span class="flex items-center justify-end gap-3 tabular-nums text-ink-2">
            <span class="h-1 w-full max-w-28 overflow-hidden rounded-full bg-line max-sm:hidden" aria-hidden="true"><span class="block h-full rounded-full bg-accent" :style="{ width: `max(${n.count ? 2 : 0}px, ${share(n)}%)` }" /></span>
            <span class="w-14 text-right">{{ formatNumber(n.count) }}</span>
          </span>
        </td>
        <td class="text-right tabular-nums text-muted max-sm:hidden">{{ roomText(room(n.net).toString()) }}</td>
      </tr>
    </tbody>
  </table>
</template>
