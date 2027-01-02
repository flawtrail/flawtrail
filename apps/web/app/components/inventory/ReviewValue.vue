<script setup lang="ts">
import type { Exposure } from "@flawtrail/core/inventory";

// What is here now, or what was suggested, by what kind of question it is.
const props = defineProps<{ q: Question; side: "now" | "suggested" }>();
const value = computed(() => (props.side === "now" ? props.q.now : props.q.suggested));
const who = computed(() => (props.side === "now" ? props.q.who?.now : props.q.who?.suggested) ?? []);
type Service = { state?: string; name?: string; product?: string; version?: string };
type Reach = { level?: Exposure; via?: string };
const service = computed(() => (value.value ?? {}) as Service);
const reach = computed(() => (value.value ?? {}) as Reach);
const hidden = computed(() => props.q.type === "system" && value.value === "");
</script>

<template>
  <span v-if="q.who" class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
    <template v-for="w in who" :key="w.id || w.name"><PersonCard v-if="w.id" :person="w" :size="18" /><span v-else>{{ w.name }}</span></template>
    <span v-if="!who.length" class="text-muted">{{ $t("inventory.review.empty") }}</span>
  </span>
  <template v-else-if="q.kind === 'service'">
    <span v-if="value">{{ stateText(service.state ?? "open") }}<span v-if="serviceText(service)" class="ml-3 text-ink-2">{{ serviceText(service) }}</span></span>
    <span v-else class="text-muted">{{ $t("inventory.review.empty") }}</span>
  </template>
  <span v-else-if="q.kind === 'exposure'" class="flex flex-wrap items-center gap-x-3 gap-y-1"><ExposureLabel :exposure="reach.level ?? 'unknown'" /><span v-if="reach.via" class="font-mono text-[0.78125rem] text-ink-2 [overflow-wrap:anywhere]">{{ reach.via }}</span></span>
  <span v-else-if="hidden" class="text-muted">{{ $t("inventory.review.hiddenValue") }}</span>
  <span v-else-if="fieldText(value) === ''" class="text-muted">{{ $t("inventory.review.empty") }}</span>
  <template v-else-if="q.type === 'asn'">{{ `AS${String(value)}` }}</template>
  <InventoryValue v-else :fact="{ type: q.type, value, unit: q.unit }" />
</template>
