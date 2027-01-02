<script setup lang="ts">
// Every field of an asset, also the empty ones. Each says who it is from, and opens with what all of them say.
const props = defineProps<{ asset: AssetDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { customer } = useInventory();
const to = (f: AssetFact) => (v: string) => samePath(customer.value, props.asset.type, f, v);
const filled = (f: AssetFact) => (f.who ? f.who.length > 0 : fieldText(f.value) !== "" || (f.key === "asn" && !!f.value));
const text = (f: AssetFact) => (f.key === "asn" && f.value ? [`AS${(f.value as { asn: number }).asn}`, (f.value as { name: string }).name].filter(Boolean).join(" ") : "");
const facts = computed(() => [...props.asset.facts].sort((a, b) => Number(filled(b)) - Number(filled(a))));
</script>

<template>
  <dl class="divide-y divide-line px-5 pb-6 text-sm">
    <div v-for="f in facts" :key="f.key" class="py-3">
      <dt class="flex items-baseline justify-between gap-3 text-xs text-muted"><span>{{ factName(f.key, f.label) }}</span><span class="inline-flex flex-wrap items-center justify-end gap-x-3"><FactSources :fact="f" :name="factName(f.key, f.label)" :asset="asset" @changed="emit('changed')" /><OldMark v-if="filled(f) && f.old && !f.held && f.observedAt" :at="f.observedAt" /></span></dt>
      <dd class="mt-1 text-ink [overflow-wrap:anywhere]">
        <span v-if="!filled(f)" class="text-faint">—</span>
        <span v-else-if="f.who" class="flex flex-wrap gap-x-3 gap-y-1"><template v-for="w in f.who" :key="w.id || w.name"><PersonCard v-if="w.id" :person="w" :size="18" /><span v-else>{{ w.name }}</span></template></span>
        <SameValue v-else-if="f.key === 'asn'" :to="to(f)(String((f.value as { asn: number }).asn))" :what="$t('inventory.facts.asn')">{{ text(f) }}</SameValue>
        <NuxtLink v-else-if="f.key === 'system' && asset.system" :to="`/systems/${asset.system.id}`" class="font-medium text-ink hover:underline">{{ asset.system.name }}</NuxtLink>
        <InventoryValue v-else :fact="f" :name="factName(f.key, f.label)" :to="to(f)" />
      </dd>
    </div>
  </dl>
</template>
