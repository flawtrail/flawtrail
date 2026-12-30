<script setup lang="ts">
import { Button, Checkbox, ErrorText, Icon, Tag, type MenuEntry, Menu } from "@flawtrail/ui";

// One suggestion: what is here now and what would be, who says so and when, and what can be done about it.
const props = defineProps<{ q: Question; asset: ReviewGroup["asset"]; current: boolean; ticked: boolean; busy: boolean; locked: boolean; error?: string }>();
const emit = defineEmits<{ tick: [on: boolean]; answer: [a: Answer]; ask: [what: "other" | "asset" | "who"]; reach: [] }>();
const open = defineModel<boolean>("open", { required: true });

const name = computed(() => questionName(props.q));
const about = computed(() => [props.asset?.key ?? props.q.report?.value, name.value].filter(Boolean).join(", "));
/** Only a name is known, and that is here already: there is nothing to compare. */
const nameOnly = computed(() => props.q.reason === "person_unknown" && fieldText(props.q.who?.now) === fieldText(props.q.who?.suggested));
const two = computed(() => (props.q.kind === "value" && !nameOnly.value) || props.q.kind === "service" || props.q.kind === "exposure");
const no = computed(() => noTo(props.q, hasNow(props.q)));
const has = (a: Question["answers"][number]) => props.q.answers.includes(a);
const day = (at: string) => formatDate(at, { day: "numeric", month: "short", year: "numeric" });
const unsupported = computed(() => props.q.reason === "unsupported");
const yes = computed(() => {
  if (!has("accept") || !yesTo(props.q)) return "";
  if (unsupported.value) return $t("inventory.review.do.remove");
  const k = props.q.kind;
  return $t(`inventory.review.do.${k === "new" ? "add" : k === "retire" ? "retire" : k === "merge" ? "merge" : hasNow(props.q) ? "use" : "accept"}`);
});
const noText = computed(() => $t(`inventory.review.do.${unsupported.value ? "keepValue" : nameOnly.value ? "asName" : props.q.kind === "retire" ? "inUse" : props.q.kind === "merge" ? "apart" : no.value}`));
const more = computed<MenuEntry[]>(() => [
  ...(props.q.reason === "person_unknown" && !nameOnly.value ? [{ label: $t("inventory.review.do.asName"), icon: "type", onSelect: () => emit("answer", { do: "accept" }) }] : []),
  ...(has("correct") && props.q.reason === "person_unknown" ? [{ label: $t("inventory.review.do.other"), icon: "pencil-line", onSelect: () => emit("ask", "other") }] : []),
]);
const report = computed(() => props.q.report);
/** What isn't said beside its address already. */
const named = (f: { key: string }) => f.key === "hostname" || f.key === "name";
const others = computed(() => (report.value?.facts ?? []).filter((f) => !named(f)));
const ports = computed(() => (report.value?.services ?? []).map((s) => [`${s.port}/${s.transport}`, serviceText(s)].filter(Boolean).join(" ")));
const reachedBy = computed(() => (report.value?.exposure ?? []).map((e) => [exposureLabel(e.level), e.via].filter(Boolean).join(", ")));
</script>

<template>
  <li :data-queue="q.id" :data-question="q.kind" :data-current="current || undefined" tabindex="-1" :aria-label="about" class="relative flex gap-3 px-4 py-3.5 outline-none data-current:bg-active focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--sk-focus)" @focusin="emit('reach')">
    <span v-if="current" class="absolute inset-y-0 left-0 w-0.5 bg-accent" aria-hidden="true" />
    <Checkbox class="pt-0.5" :model-value="ticked" :aria-label="$t('inventory.review.select', { name: about })" @update:model-value="(on: boolean) => emit('tick', on)" />
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 class="min-w-0 text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ name }}</h3>
        <span v-if="!two" class="text-xs text-muted">{{ $t("inventory.review.fromSource", { source: q.source?.name ?? "", when: day(q.observedAt) }) }}</span>
      </div>
      <div v-if="report" class="mt-1 text-sm text-ink-2 [overflow-wrap:anywhere]">
        <span class="font-mono text-[0.8125rem] font-medium text-ink">{{ report.value }}</span>
        <span v-for="f in report.facts.filter(named)" :key="f.key" class="ml-3">{{ fieldText(f.value) }}</span>
        <Tag v-for="t in report.tags" :key="t" class="ml-2">{{ t }}</Tag>
        <p v-if="ports.length" class="mt-0.5 text-xs text-muted">{{ ports.slice(0, 6).join(", ") }}<template v-if="ports.length > 6">{{ ` +${ports.length - 6}` }}</template></p>
      </div>
      <p class="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{{ questionWhy(q) }}</p>

      <dl v-if="two" class="mt-2.5 grid overflow-hidden rounded-md border border-line bg-panel text-sm max-sm:divide-y max-sm:divide-line sm:grid-cols-2 sm:divide-x sm:divide-line">
        <div class="min-w-0 px-3 py-2">
          <dt class="text-xs text-muted">{{ $t("inventory.review.now") }}</dt>
          <dd class="mt-0.5 text-ink-2 [overflow-wrap:anywhere]"><ReviewValue :q="q" side="now" /></dd>
          <dd v-if="q.from" class="mt-1 text-xs text-muted">{{ q.from.held && q.from.by ? $t("inventory.review.heldBy", { name: q.from.by, when: day(q.from.at) }) : $t("inventory.review.fromSource", { source: q.from.source, when: day(q.from.at) }) }}</dd>
        </div>
        <div class="min-w-0 px-3 py-2">
          <dt class="text-xs text-muted">{{ $t(unsupported ? "inventory.review.without" : "inventory.review.suggested") }}</dt>
          <dd class="mt-0.5 font-medium text-ink [overflow-wrap:anywhere]"><ReviewValue :q="q" side="suggested" /></dd>
          <dd v-if="!unsupported" class="mt-1 text-xs text-muted">{{ $t("inventory.review.fromSource", { source: q.source?.name ?? "", when: day(q.observedAt) }) }}</dd>
        </div>
      </dl>
      <p v-else-if="q.kind === 'retire' && (q.now as { lastSeenAt?: string })?.lastSeenAt" class="mt-1 text-sm text-ink-2">{{ $t("inventory.review.lastSeen", { when: day((q.now as { lastSeenAt: string }).lastSeenAt) }) }}</p>
      <p v-else-if="q.other" class="mt-2"><AssetName :asset="q.other" :to="`/inventory/${q.other.id}`" /></p>

      <fieldset v-if="q.networks.length" class="mt-2.5 min-w-0">
        <legend class="mb-1.5 text-xs text-muted">{{ $t("inventory.review.networks") }}</legend>
        <ul class="divide-y divide-line rounded-md border border-line bg-panel">
          <li v-for="n in q.networks" :key="n.id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 text-sm">
            <span class="min-w-0"><span class="font-medium text-ink">{{ n.name }}</span><span class="ml-3 text-muted">{{ n.asset ? [n.asset.hostname, n.asset.key].filter(Boolean).join(", ") : $t("inventory.review.networkFree") }}</span></span>
            <Button size="xs" :disabled="locked" :aria-label="`${n.name}: ${$t('inventory.review.do.inNetwork')}`" @click="emit('answer', { do: 'network', spaceId: n.id })">{{ $t("inventory.review.do.inNetwork") }}</Button>
          </li>
        </ul>
      </fieldset>

      <ErrorText v-if="error" class="mt-2">{{ error }}</ErrorText>
      <div class="mt-3 flex flex-wrap items-center gap-2 max-sm:[&>button]:min-h-10">
        <Button v-if="yes" size="sm" variant="primary" data-answer="yes" :loading="busy" :disabled="locked" @click="emit('answer', { do: 'accept' })">{{ yes }}</Button>
        <Button v-if="has('match')" size="sm" variant="primary" data-answer="yes" :disabled="locked" @click="emit('ask', 'who')">{{ $t("inventory.review.do.who") }}</Button>
        <Button v-if="has('asset')" size="sm" :disabled="locked" @click="emit('ask', 'asset')">{{ $t("inventory.review.do.isAsset") }}</Button>
        <Button size="sm" data-answer="no" :disabled="locked" @click="emit('answer', { do: no })">{{ noText }}</Button>
        <Button v-if="has('correct') && q.reason !== 'person_unknown'" size="sm" variant="ghost" :disabled="locked" @click="emit('ask', 'other')">{{ $t("inventory.review.do.other") }}</Button>
        <Menu v-if="more.length" :items="more" placement="bottom-start"><Button size="sm" variant="ghost" square icon="ellipsis" :disabled="locked" :aria-label="$t('inventory.asset.more')" /></Menu>
        <button type="button" class="ml-auto inline-flex items-center gap-1 rounded-xs text-xs text-muted hover:text-ink hover:underline" :aria-expanded="open" :aria-label="$t('inventory.review.detailsOf', { name: about })" @click="open = !open">{{ $t("inventory.review.details") }}<Icon name="chevron-down" :size="13" :class="['transition-transform', open && 'rotate-180']" /></button>
      </div>

      <dl v-if="open" class="mt-3 grid gap-x-8 gap-y-1.5 border-t border-line pt-3 text-sm [--fact-label:8rem] @[44rem]/page:grid-cols-2">
        <InventoryFact :label="$t('inventory.review.source')">{{ q.source?.name }}</InventoryFact>
        <InventoryFact :label="$t('inventory.review.seenAt')"><time :datetime="q.observedAt">{{ fullDate(q.observedAt) }}</time></InventoryFact>
        <InventoryFact :label="$t('inventory.review.suggestedAt')"><time :datetime="q.createdAt">{{ fullDate(q.createdAt) }}</time></InventoryFact>
        <InventoryFact v-if="q.finding || q.engagement" :label="$t('inventory.review.from')"><NuxtLink :to="q.finding ? `/findings/${q.finding.id}` : `/engagements/${q.engagement!.id}`" class="text-ink hover:underline">{{ q.finding?.title ?? q.engagement!.code }}</NuxtLink></InventoryFact>
        <template v-if="report">
          <InventoryFact v-if="report.network" :label="$t('inventory.review.network')">{{ report.network }}</InventoryFact>
          <InventoryFact v-for="f in others" :key="f.key" :label="factName(f.key === 'asset_owner' ? 'owner' : f.key, f.label)">{{ fieldText(f.value) }}</InventoryFact>
          <InventoryFact v-if="reachedBy.length" :label="$t('inventory.list.exposure')">{{ reachedBy.join("; ") }}</InventoryFact>
          <InventoryFact v-if="report.names.length" :label="$t('inventory.review.names')">{{ report.names.join(", ") }}</InventoryFact>
          <InventoryFact v-if="ports.length > 6" :label="$t('inventory.review.ports')">{{ ports.join(", ") }}</InventoryFact>
          <p v-if="!others.length && ports.length <= 6 && !reachedBy.length && !report.names.length && !report.seenAs" class="text-muted">{{ $t("inventory.review.nothingMore") }}</p>
        </template>
      </dl>
    </div>
  </li>
</template>
