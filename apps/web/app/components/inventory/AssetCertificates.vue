<script setup lang="ts">
import { EmptyState } from "@flawtrail/ui";
// The certificates that were seen there, each once, with the services that show it.
const props = defineProps<{ asset: AssetDetail }>();
/** Ports where one would expect a certificate, when no source sent any. */
const without = computed(() => props.asset.services.filter((s) => s.state === "open" && (s.tls || /https|tls|ssl/.test(s.name) || [443, 465, 636, 993, 995, 8443].includes(s.port))).map((s) => `${s.port}/${s.transport}`));
const day = (d: string | null) => (d ? formatDate(d, { day: "numeric", month: "short", year: "numeric" }) : "");
const certificates = computed(() => {
  const by = new Map<string, AssetDetail["certificates"][number] & { on: string[] }>();
  for (const c of props.asset.certificates) {
    const s = props.asset.services.find((x) => x.id === c.serviceId);
    const one = by.get(c.sha256) ?? { ...c, on: [] };
    if (s) one.on.push(`${s.port}/${s.transport}`);
    by.set(c.sha256, one);
  }
  return [...by.values()].sort((a, b) => (b.notAfter ?? "").localeCompare(a.notAfter ?? ""));
});
</script>

<template>
  <EmptyState v-if="!certificates.length" icon="badge-check" :title="$t('inventory.tls.none')" :description="without.length ? $t('inventory.tls.noneSeen', { ports: formatList(without.slice(0, 5)), count: without.length }) : $t('inventory.tls.noneHelp')" />
  <ul v-else class="sk-card divide-y divide-line">
    <li v-for="c in certificates" :key="c.sha256" class="px-5 py-4 text-sm">
      <p class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span class="font-medium text-ink [overflow-wrap:anywhere]">{{ certificateName(c) }}</span><span v-if="c.notAfter" :class="isPast(c.notAfter) ? 'text-danger' : 'text-muted'">{{ $t(isPast(c.notAfter) ? "inventory.ports.expired" : "inventory.ports.expires", { date: day(c.notAfter) }) }}</span></p>
      <dl class="mt-3 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.8125rem] text-ink-2 max-sm:grid-cols-1 [&>dt]:text-muted">
        <template v-if="c.issuer"><dt>{{ $t("inventory.tls.issuer") }}</dt><dd class="[overflow-wrap:anywhere]">{{ c.issuer }}</dd></template>
        <template v-if="c.names.length"><dt>{{ $t("inventory.tls.names") }}</dt><dd class="font-mono text-[0.78125rem] [overflow-wrap:anywhere]">{{ c.names.join(", ") }}</dd></template>
        <template v-if="c.notBefore"><dt>{{ $t("inventory.tls.from") }}</dt><dd>{{ day(c.notBefore) }}</dd></template>
        <template v-if="c.on.length"><dt>{{ $t("inventory.tls.used") }}</dt><dd class="font-mono text-[0.78125rem]">{{ c.on.join(", ") }}</dd></template>
        <dt>SHA-256</dt><dd class="font-mono text-[0.75rem] [overflow-wrap:anywhere]">{{ c.sha256 }}</dd>
      </dl>
    </li>
  </ul>
</template>
