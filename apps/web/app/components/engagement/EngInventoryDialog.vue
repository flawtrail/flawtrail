<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, LoadingText, Select, toast } from "@flawtrail/ui";

// Takes over what the inventory knows about targets that are in scope: field by field, beside what stands here now.
// Targets are only looked up. None is added, and none changes. What is approved is kept as it is now.
const props = defineProps<{ engagementId: string; /** Only this one. */ target?: string }>();
const emit = defineEmits<{ close: []; done: [] }>();
const open = ref(true);
watch(open, (o) => !o && emit("close"));

const url = `/api/engagements/${props.engagementId}/inventory`;
const load = () => $fetch(`/api/engagements/${props.engagementId}/inventory/offer`, { query: { target: props.target } });
type Target = Awaited<ReturnType<typeof load>>["targets"][number];
type Asset = Target["assets"][number];
type Field = Asset["fields"][number];
const offer = ref<Awaited<ReturnType<typeof load>> | null>(null);
const failed = ref("");
/** Which asset each target is, and what is ticked for it. */
const which = reactive<Record<string, string>>({});
const on = reactive<Record<string, Record<string, boolean>>>({});
const shown = reactive<Record<string, boolean>>({});

const assetOf = (t: Target): Asset | undefined => t.assets.find((a) => a.id === which[t.target]);
const news = (a: Asset | undefined): Field[] => a?.fields.filter((f) => !f.same) ?? [];
/** What stands here already, or somebody wrote here, is for them to choose. */
const usual = (f: Field) => f.usual && !f.now;
const tick = (t: Target) => (on[t.target] = Object.fromEntries(news(assetOf(t)).map((f) => [f.field, usual(f)])));
function choose(t: Target, id: string | null | undefined) {
  which[t.target] = id ?? "";
  tick(t);
}
async function start() {
  failed.value = "";
  try {
    offer.value = await load();
    for (const t of offer.value.targets) choose(t, t.assets.length === 1 ? t.assets[0]!.id : "");
    const few = found.value.length <= 4;
    for (const t of found.value) shown[t.target] = few || t.is === "several";
  } catch (e) {
    failed.value = errorMessage(e);
  }
}
onMounted(start);

const found = computed(() => offer.value?.targets.filter((t) => t.assets.length && (t.is === "several" || news(assetOf(t)).length || t.inside)) ?? []);
const same = computed(() => offer.value?.targets.filter((t) => t.is !== "several" && t.assets.length && !news(assetOf(t)).length && !t.inside) ?? []);
const without = computed(() => offer.value?.targets.filter((t) => !t.assets.length) ?? []);
const WHY = { unknown: "inventory.scope.why.unknown", wildcard: "inventory.scope.why.wildcard", other: "inventory.scope.why.other" } as const;
const why = (t: Target) => (t.is === "excluded" ? $t("inventory.scope.why.excluded") : t.is === "range" ? inside(t) : $t(WHY[t.why ?? "unknown"]));
const inside = (t: Target) => (t.inside?.assets ? $t(t.inside.exposed ? "inventory.scope.insideExposed" : "inventory.scope.inside", { count: t.inside.assets, exposed: formatNumber(t.inside.exposed) }) : $t("inventory.scope.insideNone"));

// ── One kind of detail for all targets ──
// It is about targets where nothing stands yet. What would take the place of something is ticked one at a time.
const kinds = computed(() => {
  const all = new Map<string, { field: string; name: string; on: number; of: number }>();
  for (const t of found.value) for (const f of news(assetOf(t)).filter((x) => !x.now)) {
    const k = all.get(f.field) ?? { field: f.field, name: scopeFieldName(f.field, f.label), on: 0, of: 0 };
    all.set(f.field, { ...k, on: k.on + Number(!!on[t.target]?.[f.field]), of: k.of + 1 });
  }
  const place = (f: string) => { const i = SCOPE_FIELDS.indexOf(f); return i < 0 ? SCOPE_FIELDS.length : i; };
  return [...all.values()].sort((a, b) => place(a.field) - place(b.field));
});
function tickAll(field: string, is: boolean) {
  for (const t of found.value) for (const f of news(assetOf(t))) if (f.field === field && (!is || !f.now)) on[t.target]![field] = is;
}

const body = computed(() => ({
  targets: found.value.flatMap((t) => {
    const a = assetOf(t);
    const fields = news(a).filter((f) => on[t.target]?.[f.field]).map((f) => ({ field: f.field, stamp: f.stamp }));
    return a && fields.length ? [{ target: t.target, assetId: a.id, fields }] : [];
  }),
}));
const count = computed(() => body.value.targets.length);
const busy = ref(false);
async function save() {
  if (!count.value || busy.value) return;
  busy.value = true;
  try {
    await api(url, { method: "POST", body: body.value });
    toast.success($t("inventory.scope.taken", { count: count.value }));
    emit("done");
    open.value = false;
  } catch {
    // Said already. Somebody may have changed the inventory, so show what it says now.
    await start();
  } finally {
    busy.value = false;
  }
}
/** The asset's address and hostname, where the target doesn't say them itself. */
const also = (t: Target) => [assetOf(t)?.key, assetOf(t)?.hostname].filter((x) => x && !t.value.toLowerCase().includes(x.toLowerCase())).join(", ");
const named = (a: Asset) => [a.key, a.hostname, a.network].filter(Boolean).join(", ");
</script>

<template>
  <Dialog v-model:open="open" size="2xl" :title="$t('inventory.scope.title')" :description="$t('inventory.scope.help')">
    <LoadFailed v-if="failed" :title="failed" :again="start" />
    <LoadingText v-else-if="!offer" />
    <EmptyState v-else-if="!offer.targets.length" icon="crosshair" :title="$t('inventory.scope.noTargets')" :description="$t('inventory.scope.noTargetsHelp')" />
    <form v-else id="scope-inventory" class="flex flex-col gap-5" @submit.prevent="save">
      <fieldset v-if="found.length > 1 && kinds.length" class="rounded-md bg-sunken px-4 py-3">
        <legend class="sr-only">{{ $t("inventory.scope.forAll") }}</legend>
        <p class="mb-2 text-sm text-ink">{{ $t("inventory.scope.forAll") }}</p>
        <div class="flex flex-wrap gap-x-5 gap-y-2">
          <Checkbox v-for="k in kinds" :key="k.field" :model-value="k.on === k.of" :some="k.on > 0 && k.on < k.of" :label="k.name" @update:model-value="(is: boolean) => tickAll(k.field, is)" />
        </div>
      </fieldset>

      <section v-for="t in found" :key="t.target" :aria-label="t.value" class="pb-2">
        <div class="flex items-start justify-between gap-x-4">
          <h3 class="flex min-w-0 flex-wrap items-baseline gap-x-3 pt-0.5 text-sm">
            <span class="font-mono font-medium text-ink [overflow-wrap:anywhere]">{{ t.value }}</span>
            <span v-if="also(t)" class="text-muted [overflow-wrap:anywhere]">{{ also(t) }}</span>
            <OldMark v-if="assetOf(t)?.stale" :at="assetOf(t)!.lastSeenAt ?? undefined" />
          </h3>
          <Button v-if="found.length > 1 && news(assetOf(t)).length" variant="ghost" size="xs" class="shrink-0" :icon="shown[t.target] ? 'chevron-up' : 'chevron-down'" :aria-expanded="!!shown[t.target]" @click="shown[t.target] = !shown[t.target]">{{ $t("inventory.scope.chosen", { on: Object.values(on[t.target] ?? {}).filter(Boolean).length, of: news(assetOf(t)).length }) }}</Button>
        </div>
        <p v-if="t.inside" class="mt-1 text-sm text-muted">{{ inside(t) }}</p>
        <Select v-if="t.is === 'several'" class="mt-2 max-w-md" :model-value="which[t.target] || null" :label="$t('inventory.scope.which')" :placeholder="$t('inventory.scope.choose')" :options="t.assets.map((a) => ({ value: a.id, label: named(a) }))" @update:model-value="(id) => choose(t, id)" />
        <p v-if="t.is === 'several' && !assetOf(t)" class="mt-1.5 flex items-center gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="13" />{{ $t("inventory.scope.several", { count: t.assets.length }) }}</p>
        <div v-if="shown[t.target] && news(assetOf(t)).length" class="@container mt-3">
          <table class="sk-table offer w-full table-fixed" :aria-label="t.value">
            <thead><tr><th class="w-48">{{ $t("inventory.scope.detail") }}</th><th class="w-52">{{ $t("inventory.scope.here") }}</th><th>{{ $t("inventory.scope.there") }}</th><th class="w-40">{{ $t("inventory.scope.seen") }}</th></tr></thead>
            <tbody>
              <tr v-for="f in news(assetOf(t))" :key="f.field">
                <td><Checkbox v-model="on[t.target]![f.field]!" :label="scopeFieldName(f.field, f.label)" /></td>
                <td :data-name="$t('inventory.scope.here')" :class="f.now ? 'text-ink-2' : 'text-faint'">
                  <span class="[overflow-wrap:anywhere]">{{ f.now ? scopeText({ ...f.now, field: f.field }) : $t("inventory.scope.nothing") }}</span>
                  <span v-if="f.written" class="mt-0.5 block text-xs text-warning">{{ $t("inventory.scope.writtenHere") }}</span>
                </td>
                <td :data-name="$t('inventory.scope.there')" class="font-medium text-ink [overflow-wrap:anywhere]">{{ scopeText(f) }}</td>
                <td class="text-xs text-muted">{{ scopeSource(f.source) }}<time :datetime="f.observedAt" :title="fullDate(f.observedAt)" :class="f.source && 'block'">{{ timeAgo(f.observedAt) }}</time></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <EmptyState v-if="!found.length" compact icon="network" :title="$t(same.length ? 'inventory.scope.upToDate' : 'inventory.scope.noMatch')" :description="$t(same.length ? 'inventory.scope.upToDateHelp' : 'inventory.scope.noMatchHelp')" />
      <details v-if="without.length" class="group text-sm" :open="!found.length">
        <summary class="cursor-pointer rounded-sm text-muted hover:text-ink">{{ $t("inventory.scope.without", { count: without.length }) }}</summary>
        <ul class="mt-2 flex flex-col gap-1.5">
          <li v-for="t in without" :key="t.target" class="flex flex-wrap gap-x-3"><span class="font-mono text-[0.8125rem] text-ink-2 [overflow-wrap:anywhere]">{{ t.value }}</span><span class="text-muted">{{ why(t) }}</span></li>
        </ul>
      </details>
      <p v-if="same.length && found.length" class="text-sm text-muted">{{ $t("inventory.scope.same", { count: same.length }) }}</p>
      <p v-if="found.length" class="flex items-start gap-2 text-xs text-muted"><Icon name="eye" :size="14" class="mt-px shrink-0" />{{ $t("inventory.scope.audience") }}</p>
    </form>
    <template v-if="offer?.targets.length && !failed" #footer>
      <Button variant="ghost" @click="open = false">{{ $t(found.length ? "app.common.cancel" : "app.common.done") }}</Button>
      <Button v-if="found.length" variant="primary" type="submit" form="scope-inventory" :disabled="!count" :loading="busy">{{ count ? $t("inventory.scope.take", { count }) : $t("inventory.scope.takeNone") }}</Button>
    </template>
  </Dialog>
</template>

<style scoped>
.offer td { vertical-align: top; padding-block: 0.5rem; }
@container (width < 38rem) {
  .offer, .offer tbody { display: block; }
  .offer thead { display: none; }
  .offer tr { display: block; padding-block: 0.625rem; border-bottom: 1px solid var(--sk-line); }
  .offer td { display: block; height: auto; padding: 0 0 0 1.625rem; border: none; }
  .offer td:first-child { padding: 0 0 0.25rem; }
  .offer td[data-name]::before { content: attr(data-name) ": "; font-weight: 400; color: var(--sk-muted); }
}
</style>
