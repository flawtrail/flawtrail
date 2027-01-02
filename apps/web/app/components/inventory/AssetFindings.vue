<script setup lang="ts">
import { Button, EmptyState, Menu, toast, type MenuEntry } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";

// The findings that affect this asset, and that this person may see. One that affects several of its services is here once.
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
type Linked = AssetDetail["findings"][number];

const rows = computed(() => {
  const all = new Map<string, { finding: Linked; links: { link: string; where: string }[] }>();
  for (const f of props.asset.findings) {
    const s = props.asset.services.find((x) => x.id === f.serviceId);
    const e = s?.endpoints.find((x) => x.id === f.endpointId);
    const row = all.get(f.id) ?? { finding: f, links: [] };
    row.links.push({ link: f.link, where: s ? [`${s.port}/${s.transport}`, e && [e.method, `${e.host}${e.path}`].filter(Boolean).join(" ")].filter(Boolean).join(" ") : "" });
    all.set(f.id, row);
  }
  return [...all.values()];
});

async function search(q: string): Promise<PickerItem[]> {
  const { items } = await $fetch(`/api/inventory/assets/${props.asset.id}/findings`, { query: { q } });
  return items.map((f) => ({ value: f.id, label: [f.ref, f.title].filter(Boolean).join(" "), hint: f.engagement }));
}
async function link(id: string | null) {
  if (!id) return;
  const { already } = await api<{ already: boolean }>(`/api/findings/${id}/assets`, { method: "POST", body: { assetId: props.asset.id } });
  if (already) toast.info($t("inventory.findings.already"));
  else toast.success($t("inventory.findings.linked"));
  emit("changed");
}
async function unlink(f: Linked, link: string) {
  await api(`/api/findings/${f.id}/assets/${link}`, { method: "DELETE" });
  toast.success($t("inventory.findings.unlinked"));
  emit("changed");
}
const menu = (r: (typeof rows.value)[number]): MenuEntry[] => r.links.map((l) => ({ label: l.where ? $t("inventory.findings.unlinkFrom", { port: l.where }) : $t("inventory.findings.unlink"), icon: "x", onSelect: () => void unlink(r.finding, l.link) }));
</script>

<template>
  <EmptyState v-if="!rows.length" icon="shield-alert" :title="$t('inventory.findings.none')" :description="$t('inventory.findings.noneHelp')">
    <FindingSearchPicker v-if="asset.may.inside" :search="search" :placeholder="$t('inventory.findings.find')" :empty="$t('inventory.images.noFindings')" width="w-[min(92vw,30rem)]" @select="link"><Button icon="plus">{{ $t("inventory.findings.link") }}</Button></FindingSearchPicker>
  </EmptyState>
  <div v-else>
    <div v-if="asset.may.inside" class="mb-4 flex justify-end">
      <FindingSearchPicker :search="search" :placeholder="$t('inventory.findings.find')" :empty="$t('inventory.images.noFindings')" width="w-[min(92vw,30rem)]" @select="link"><Button icon="plus">{{ $t("inventory.findings.link") }}</Button></FindingSearchPicker>
    </div>
    <ul class="sk-card divide-y divide-line">
      <li v-for="r in rows" :key="r.finding.id" class="flex items-center gap-1 pr-2 hover:bg-hover">
        <NuxtLink :to="`/findings/${r.finding.id}`" class="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <SeverityBadge :severity="r.finding.severity" variant="square" />
          <span class="min-w-0 flex-1 basis-56">
            <span class="block font-medium text-ink [overflow-wrap:anywhere]">{{ r.finding.title }}</span>
            <span class="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
              <RefTag v-if="r.finding.ref" :value="r.finding.ref" muted /><span>{{ r.finding.engagement.title }}</span>
              <template v-for="l in r.links" :key="l.link"><span v-if="l.where" class="font-mono">{{ l.where }}</span></template>
            </span>
          </span>
          <span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span v-if="r.finding.retest" :class="r.finding.retest.result === 'failed' && 'text-danger'">{{ $t(`inventory.findings.retest.${r.finding.retest.result as "passed"}`) }}</span>
            <time :datetime="r.finding.updatedAt" :title="fullDate(r.finding.updatedAt)">{{ $t("inventory.findings.updated", { when: timeAgo(r.finding.updatedAt) }) }}</time>
          </span>
          <RemediationBadge v-if="r.finding.status" :status="r.finding.status" /><FindingStateBadge v-else :state="r.finding.state" />
        </NuxtLink>
        <Menu v-if="r.finding.mayChange" :items="menu(r)" placement="bottom-end"><Button size="sm" square variant="ghost" icon="ellipsis" :aria-label="$t('inventory.findings.actions', { name: r.finding.title })" /></Menu>
      </li>
    </ul>
  </div>
</template>
