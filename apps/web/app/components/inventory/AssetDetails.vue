<script setup lang="ts">
// Every field of an asset, also the empty ones, and what each source says where they don't agree.
const props = defineProps<{ asset: AssetDetail }>();
const filled = (f: AssetFact) => (f.who ? f.who.length > 0 : fieldText(f.value) !== "" || (f.key === "asn" && !!f.value));
const text = (f: AssetFact) => (f.key === "asn" && f.value ? [`AS${(f.value as { asn: number }).asn}`, (f.value as { name: string }).name].filter(Boolean).join(" ") : "");
const facts = computed(() => [...props.asset.facts].sort((a, b) => Number(filled(b)) - Number(filled(a))));
</script>

<template>
  <dl class="divide-y divide-line px-5 pb-6 text-sm">
    <div v-for="f in facts" :key="f.key" class="py-3">
      <dt class="flex items-baseline justify-between gap-3 text-xs text-muted"><span>{{ factName(f.key, f.label) }}</span><span v-if="filled(f)">{{ f.held ? $t("inventory.asset.byHand") : f.source }}</span></dt>
      <dd class="mt-1 text-ink [overflow-wrap:anywhere]">
        <span v-if="!filled(f)" class="text-faint">—</span>
        <span v-else-if="f.who" class="flex flex-wrap gap-x-3 gap-y-1"><template v-for="w in f.who" :key="w.id || w.name"><PersonCard v-if="w.id" :person="w" :size="18" /><span v-else>{{ w.name }}</span></template></span>
        <template v-else-if="f.key === 'asn'">{{ text(f) }}</template>
        <InventoryValue v-else :fact="f" />
      </dd>
      <ul v-if="f.said.length > 1" class="mt-2 flex flex-col gap-1 border-l border-line pl-3 text-xs text-muted">
        <li v-for="(s, i) in f.said" :key="i" class="flex flex-wrap justify-between gap-x-3"><span class="min-w-0">{{ s.who ? s.who.map((w) => w.name).join(", ") : fieldText(s.value) }}</span><span>{{ s.held ? $t("inventory.asset.byHand") : s.source }}, {{ timeAgo(s.observedAt) }}</span></li>
      </ul>
    </div>
  </dl>
</template>
