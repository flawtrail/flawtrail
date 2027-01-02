<script setup lang="ts">
import { onKeyStroke } from "@vueuse/core";
import { Button, Checkbox, EmptyState, Kbd, TextField, toast } from "@flawtrail/ui";
import type { Chosen } from "~/components/inventory/ReviewMany.vue";

// What agents, scans and plugins suggested and may not do by themselves: each with what is here now, what would be, and
// who says so. Nothing in the inventory changes before somebody answers.

const route = useRoute();
const router = useRouter();
const inventory = useInventory();
const customer = computed(() => inventory.customer.value ?? "own");
const whose = computed(() => inventory.side.value.customers.find((c) => c.id === customer.value)?.name || $t("inventory.side.own"));
useHead({ title: () => `${$t("inventory.review.title")}, ${whose.value}` });

// ── The filters are in the page's address ──
const KEYS = ["kind", "reason", "source", "asset", "q"] as const;
type Key = (typeof KEYS)[number];
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const at = shallowRef(route.query);
watch(() => route.query, (now) => route.path === "/inventory/review" && (at.value = now));
const page = computed(() => Math.max(1, Number(text(at.value.page)) || 1));
const filter = computed(() => Object.fromEntries(KEYS.flatMap((k) => (text(at.value[k]) ? [[k, text(at.value[k])]] : []))) as Partial<Record<Key, string>>);
const narrowed = computed(() => Object.keys(filter.value).length > 0);
const change = (over: Partial<Record<Key | "page", string | undefined>>) => router.replace({ query: { customer: customer.value, ...filter.value, ...over } });
const one = (key: Key) => computed({ get: () => (filter.value[key] ? [filter.value[key]!] : []), set: (v: string[]) => void change({ [key]: v.at(-1) }) });
const kind = one("kind");
const reason = one("reason");
const source = one("source");
const search = ref(filter.value.q ?? "");
let timer: ReturnType<typeof setTimeout> | undefined;
watch(search, (v) => {
  clearTimeout(timer);
  if (v.trim() !== (filter.value.q ?? "")) timer = setTimeout(() => void change({ q: v.trim() || undefined }), 250);
});
watch(() => filter.value.q, (q) => (q ?? "") !== search.value.trim() && (search.value = q ?? ""));
onBeforeUnmount(() => clearTimeout(timer));

const { data, error, refresh, pending } = canFail(await useFetch("/api/inventory/review", { key: "inventory-review", query: computed(() => ({ customer: customer.value, ...filter.value, page: page.value })) }));
const groups = computed(() => (data.value?.groups ?? []) as ReviewGroup[]);
const questions = computed(() => groups.value.flatMap((g) => g.items));
const total = computed(() => data.value?.total ?? 0);
const pages = computed(() => Math.max(1, Math.ceil(total.value / (data.value?.per ?? 50))));
// The last ones of a page were answered, or the address is an old one.
watch([page, pages, pending], () => !pending.value && total.value && page.value > pages.value && void change({ page: pages.value > 1 ? String(pages.value) : undefined }));
const kinds = computed(() => (data.value?.kinds ?? []).map((k) => ({ value: k.value, label: $t(`inventory.review.kinds.${k.value}`), count: k.count })));
const reasons = computed(() => (data.value?.reasons ?? []).map((r) => ({ value: r.value, label: $t(`inventory.review.reasons.${r.value}`), count: r.count })));
const sources = computed(() => (data.value?.sources ?? []).map((s) => ({ value: s.value, label: s.name, count: s.count })));
/** The list is about one asset, and nothing else narrows it. */
const onlyAsset = computed(() => !!filter.value.asset && Object.keys(filter.value).length === 1);

// ── Which one the keys are about, and the ones that are ticked ──
const current = ref<string | null>(null);
const opened = ref(new Set<string>());
const ticked = ref<Map<string, Chosen>>(new Map());
const errors = ref<Record<string, string>>({});
const nameOf = (q: Question) => [groups.value.find((g) => g.items.some((i) => i.id === q.id))?.asset?.key ?? q.report?.value, questionName(q)].filter(Boolean).join(", ");
const chosenOf = (q: Question): Chosen => ({ id: q.id, mark: q.mark, kind: q.kind, reason: q.reason, answers: q.answers, name: nameOf(q) });
function tick(q: Question, on: boolean) {
  const next = new Map(ticked.value);
  if (on) next.set(q.id, chosenOf(q));
  else next.delete(q.id);
  ticked.value = next;
}
const allHere = computed({
  get: () => questions.value.length > 0 && questions.value.every((q) => ticked.value.has(q.id)),
  set: (on: boolean) => (ticked.value = on ? new Map([...ticked.value, ...questions.value.map((q) => [q.id, chosenOf(q)] as const)]) : new Map()),
});
const gathering = ref(false);
async function tickAll() {
  gathering.value = true;
  try {
    const { items } = await api<{ items: Chosen[] }>("/api/inventory/review/ids", { query: { customer: customer.value, ...filter.value } });
    const here = new Map(questions.value.map((q) => [q.id, chosenOf(q)]));
    ticked.value = new Map(items.map((i) => [i.id, here.get(i.id) ?? i]));
  } finally {
    gathering.value = false;
  }
}
watch([customer, () => JSON.stringify(filter.value)], () => (ticked.value = new Map()));
let last = 0;
watch(questions, (list) => {
  const i = list.findIndex((q) => q.id === current.value);
  if (i < 0) current.value = current.value === null ? null : (list[Math.min(last, list.length - 1)]?.id ?? null);
  else last = i;
});
watch(current, (id) => (last = Math.max(0, questions.value.findIndex((q) => q.id === id))));

// ── Answers ──
const busy = ref<string | null>(null);
const asking = ref<{ q: Question; what: "other" | "asset" | "who"; asset: ReviewGroup["asset"] } | null>(null);
const askOpen = ref(false);
const askError = ref("");
function ask(q: Question, what: "other" | "asset" | "who") {
  asking.value = { q, what, asset: groups.value.find((g) => g.items.some((i) => i.id === q.id))?.asset ?? null };
  askError.value = "";
  askOpen.value = true;
}
/** After an answer the list is a new one. Whoever uses the keyboard goes on with the one that took its place. */
async function reload() {
  const held = !!document.activeElement?.closest("[data-question]") || document.activeElement === document.body;
  await Promise.all([refresh(), inventory.refresh()]);
  await nextTick();
  if (held && current.value) document.querySelector<HTMLElement>(`[data-queue="${current.value}"]`)?.focus({ preventScroll: true });
}
function tell(outcomes: Outcome[]) {
  const done = outcomes.flatMap((o) => ("state" in o ? [o.state] : []));
  const real = done.filter((s) => s !== "outdated");
  if (real.length) toast.success($t(`inventory.review.done.${real[0]!}`, { count: real.length }));
  else if (done.length) toast.info($t("inventory.review.done.outdated", { count: done.length }));
}
async function answer(q: Question, a: Answer) {
  if (busy.value) return;
  busy.value = q.id;
  current.value = q.id;
  delete errors.value[q.id];
  askError.value = "";
  try {
    const outcomes = await answerAll(customer.value, [q], a);
    const mine = outcomes.find((o) => o.id === q.id)!;
    if ("error" in mine) {
      const why = refusedText(mine);
      // It stays where it is, with why. One that is gone leaves the list.
      if (mine.error === "failed" || mine.error === "notThis") return void (askOpen.value ? (askError.value = why) : (errors.value[q.id] = why));
      askOpen.value = false;
      toast.warning(why);
    } else {
      askOpen.value = false;
      tell(outcomes);
    }
    ticked.value.delete(q.id);
    ticked.value = new Map(ticked.value);
    await reload();
  } catch (e) {
    if (askOpen.value) askError.value = errorMessage(e);
    else errors.value[q.id] = errorMessage(e);
  } finally {
    busy.value = null;
  }
}
const many = ref(false);
const does = ref<"accept" | "dismiss">("accept");
const chosen = computed(() => [...ticked.value.values()]);
const list = shallowRef<Chosen[]>([]);
function askMany(what: "accept" | "dismiss") {
  list.value = chosen.value;
  does.value = what;
  many.value = true;
}
async function manyDone(outcomes: Outcome[]) {
  tell(outcomes);
  const left = new Set(outcomes.map((o) => o.id));
  ticked.value = new Map([...ticked.value].filter(([id]) => !left.has(id)));
  await reload();
}

// ── Keys ──
function move(d: number) {
  const list = questions.value;
  if (!list.length) return;
  const i = list.findIndex((q) => q.id === current.value);
  current.value = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))]!.id;
  void nextTick(() => {
    const line = document.querySelector<HTMLElement>(`[data-queue="${current.value}"]`);
    line?.scrollIntoView({ block: "nearest" });
    line?.focus({ preventScroll: true });
  });
}
const press = (which: "yes" | "no") => document.querySelector<HTMLElement>(`[data-queue="${current.value}"] [data-answer="${which}"]`)?.click();
function open(id: string, on: boolean) {
  const next = new Set(opened.value);
  if (on) next.add(id);
  else next.delete(id);
  opened.value = next;
}
onKeyStroke(true, (ev) => {
  // Enter works on what has the focus. Only on the line itself does it open the details.
  if (ev.key === "Enter" && !ev.defaultPrevented && !hasOverlay() && current.value && (ev.target as HTMLElement | null)?.dataset?.queue === current.value) return void (open(current.value, !opened.value.has(current.value)), ev.preventDefault());
  if (keyTaken(ev) || ev.repeat && ev.key !== "j" && ev.key !== "k") return;
  const q = questions.value.find((x) => x.id === current.value);
  if (ev.key === "j") move(1);
  else if (ev.key === "k") move(-1);
  else if (ev.key === "x" && q) tick(q, !ticked.value.has(q.id));
  else if (ev.key === "a" && (q || ticked.value.size)) ticked.value.size ? askMany("accept") : press("yes");
  else if (ev.key === "d" && (q || ticked.value.size)) ticked.value.size ? askMany("dismiss") : press("no");
  else return;
  ev.preventDefault();
});
const singleKeys = useSingleKeys();
</script>

<template>
  <PageBody width="xl">
    <BackLink :to="listPath({ customer })" :label="$t('inventory.review.back', { name: whose })" />
    <PageHeader :title="$t('inventory.review.title')" :description="data?.all && !(filter.asset && !total) ? $t('inventory.review.waiting', { count: data.all }) : undefined" />

    <LoadFailed v-if="error && !data" :title="$t('inventory.review.title')" :again="refresh" />
    <EmptyState v-else-if="!data?.all" icon="circle-check" :title="$t('inventory.review.none')" :description="$t('inventory.review.noneHelp')" />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2 pb-4">
        <TextField v-model="search" icon="search" size="sm" class="w-full sm:w-72" :placeholder="$t('inventory.review.search')" :aria-label="$t('inventory.review.search')" />
        <FilterChip v-if="kinds.length > 1 || kind.length" v-model="kind" :label="$t('inventory.review.what')" :options="kinds" />
        <FilterChip v-if="reasons.length > 1 || reason.length" v-model="reason" :label="$t('inventory.review.why')" :options="reasons" />
        <FilterChip v-if="sources.length > 1 || source.length" v-model="source" :label="$t('inventory.review.source')" :options="sources" />
        <span v-if="filter.asset" class="inline-flex min-h-7 items-center gap-2 rounded-md bg-accent-soft px-2.5 text-xs font-medium text-accent-text max-sm:min-h-9">
          <span v-if="data.asset" class="font-mono">{{ $t("inventory.review.onlyAsset", { name: data.asset.key }) }}</span>
          <button type="button" class="hover:underline" @click="change({ asset: undefined })">{{ $t("inventory.review.allAssets") }}</button>
        </span>
        <Button v-if="narrowed" size="xs" variant="ghost" class="max-sm:min-h-9" @click="change({ kind: undefined, reason: undefined, source: undefined, asset: undefined, q: undefined })">{{ $t("inventory.list.clear") }}</Button>
      </div>

      <EmptyState v-if="!questions.length && !pending && onlyAsset" compact icon="circle-check" :title="$t('inventory.review.assetDone', { name: data.asset?.key ?? $t('inventory.review.thisAsset') })" :description="$t('inventory.review.otherWaiting', { count: data.all })"><Button @click="change({ asset: undefined })">{{ $t("inventory.review.allAssets") }}</Button></EmptyState>
      <EmptyState v-else-if="!questions.length && !pending" compact icon="search" :title="$t('inventory.review.noMatch')" />
      <template v-else>
        <div class="sticky top-0 z-10 mb-3 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg py-2">
          <Checkbox v-model="allHere" :some="ticked.size > 0" class="pl-[1.0625rem]" :label="ticked.size ? undefined : $t('inventory.review.selectPage')" :aria-label="$t('inventory.review.selectPage')" />
          <template v-if="ticked.size">
            <span class="text-sm font-medium text-ink tabular-nums">{{ $t("app.filter.chosen", { count: ticked.size }) }}</span>
            <Button size="sm" variant="primary" icon="check" @click="askMany('accept')">{{ $t("inventory.review.acceptMany", { count: ticked.size }) }}</Button>
            <Button size="sm" icon="circle-slash" @click="askMany('dismiss')">{{ $t("inventory.review.dismissMany", { count: ticked.size }) }}</Button>
            <Button v-if="allHere && total > ticked.size" size="sm" variant="ghost" :loading="gathering" @click="tickAll">{{ $t("inventory.review.selectAll", { count: total }) }}</Button>
            <Button size="sm" variant="ghost" @click="ticked = new Map()">{{ $t("inventory.list.unselect") }}</Button>
          </template>
          <p v-else-if="singleKeys" class="ml-auto flex items-center gap-4 text-xs text-muted max-lg:hidden">
            <span class="inline-flex items-center gap-1"><Kbd shortcut="J" /><Kbd shortcut="K" />{{ $t("inventory.review.keys.move") }}</span>
            <span class="inline-flex items-center gap-1"><Kbd shortcut="X" />{{ $t("inventory.review.keys.select") }}</span>
            <span class="inline-flex items-center gap-1"><Kbd shortcut="A" />{{ $t("inventory.review.keys.accept") }}</span>
            <span class="inline-flex items-center gap-1"><Kbd shortcut="D" />{{ $t("inventory.review.keys.keep") }}</span>
            <span class="inline-flex items-center gap-1"><Kbd shortcut="Enter" />{{ $t("inventory.review.keys.details") }}</span>
          </p>
        </div>
        <div class="flex flex-col gap-4" :aria-busy="pending">
          <section v-for="g in groups" :key="g.key" class="min-w-0 overflow-hidden rounded-lg border border-line bg-panel" :aria-label="g.asset?.key ?? g.items[0]?.report?.value">
            <h2 v-if="g.asset" class="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-2"><AssetName :asset="g.asset" :to="`/inventory/${g.asset.id}`" /><ExposureLabel :exposure="g.asset.exposure" class="text-sm" /></h2>
            <ul class="divide-y divide-line">
              <ReviewQuestion
                v-for="q in g.items" :key="q.id" :q="q" :asset="g.asset" :current="q.id === current" :ticked="ticked.has(q.id)" :busy="busy === q.id" :locked="!!busy" :error="errors[q.id]" :open="opened.has(q.id)"
                @update:open="(on: boolean) => open(q.id, on)" @tick="(on) => tick(q, on)" @reach="current = q.id" @answer="(a) => answer(q, a)" @ask="(w) => ask(q, w)"
              />
            </ul>
          </section>
        </div>
        <InventoryPager :page="page" :per="data?.per ?? 50" :total="total" @change="(p) => change({ page: p > 1 ? String(p) : undefined })" />
      </template>
    </template>

    <ReviewAnswer v-if="asking" v-model:open="askOpen" :q="asking.q" :what="asking.what" :asset="asking.asset" :customer="customer" :busy="!!busy" :error="askError" @answer="(a) => answer(asking!.q, a)" />
    <ReviewMany v-model:open="many" :items="list" :does="does" :customer="customer" @done="manyDone" />
  </PageBody>
</template>
