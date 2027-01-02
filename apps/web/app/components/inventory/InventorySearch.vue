<script setup lang="ts">
import { writeFilter } from "@flawtrail/core/inventory";
import { SearchField } from "@flawtrail/ui";
import type { FacetPage, FacetValue } from "~~/server/utils/inventory/facets";

// The search above a list of assets. A part of a name or an address finds at once. While somebody writes, it offers the
// filters that they can mean: "ngi" is the software nginx, and "port:" has the ports that are there.
const props = defineProps<{ query: ListQuery; filters: ListFilter[]; within: Record<string, unknown>; label: string }>();
const emit = defineEmits<{ change: [q: ListQuery] }>();

const text = ref(props.query.q ?? "");
watch(() => props.query.q, (q) => (q ?? "") !== text.value.trim() && (text.value = q ?? ""));
let timer: ReturnType<typeof setTimeout> | undefined;
const send = (q: ListQuery) => (clearTimeout(timer), emit("change", q));
/** It finds while they write. A filter waits until it is whole: port:4 is on the way to port:443. */
function soon() {
  clearTimeout(timer);
  if (begun.value) return;
  if (text.value.trim() !== (props.query.q ?? "")) timer = setTimeout(() => send({ q: text.value.trim() || undefined }), 250);
}

// ── What it can mean ──
const wanted = ref(false);
interface Offer {
  id: string;
  label: string;
  filter: ListFilter;
  /** Without one it is the filter itself, and what comes after the colon is still to be written. */
  value?: string;
  not?: boolean;
  count?: number;
}
const EACH = 8;
const now = computed(() => writing(text.value));
const begun = computed(() => filterBegun(now.value.word, props.filters));
const values = shallowRef<{ word: string; offers: Offer[] }>({ word: "", offers: [] });
const isFor = (text: string, f: ListFilter) => f.label.toLocaleLowerCase().split(" ").some((w) => w.startsWith(text)) || f.word.toLowerCase().startsWith(text);
/** For somebody who hasn't written anything yet: the others have a button beside the box. */
const FIRST: readonly FilterKey[] = ["port", "service", "software", "os", "system", "finding", "first", "changed", "expires"];
const names = computed<Offer[]>(() => {
  const word = now.value.word.toLocaleLowerCase();
  if (begun.value) return [];
  const some = word ? props.filters.filter((f) => word.length > 1 && isFor(word, f)).slice(0, 3) : FIRST.flatMap((k) => props.filters.find((f) => f.key === k) ?? []);
  return some.map((f) => ({ id: f.key, label: f.label, filter: f }));
});
const offers = computed(() => [...names.value, ...(values.value.word === now.value.word ? values.value.offers : [])]);
let looking: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
watch([now, wanted, () => props.filters], () => {
  clearTimeout(looking);
  const mine = ++asked;
  const { word } = now.value;
  const b = begun.value;
  if (!wanted.value || (!b && word.length < 2)) return;
  if (b && b.filter.from !== "counted") return void (values.value = { word, offers: known(b.filter, b.like, b.not) });
  looking = setTimeout(async () => {
    const got = b
      ? await api<FacetPage>("/api/inventory/facets", { query: { ...props.within, q: undefined, of: b.filter.key, like: b.like.replaceAll("*", "") }, quiet: true }).then((p) => p.items.map((v) => offer(b.filter, v, b.not)), () => [])
      : await api<{ items: ({ filter: string } & FacetValue)[] }>("/api/inventory/suggest", { query: { ...props.within, q: undefined, like: word }, quiet: true }).then((s) => s.items.flatMap((v) => { const f = props.filters.find((x) => x.key === v.filter); return f ? [offer(f, v)] : []; }), () => []);
    if (mine === asked) values.value = { word, offers: [...got.slice(0, b ? EACH * 2 : EACH), ...(b ? known(b.filter, b.like, b.not) : [])].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i) };
  }, 150);
});
const offer = (f: ListFilter, v: FacetValue, not = false): Offer => ({ id: `${f.key}:${v.value}`, label: valueText(f, v.value, { [v.value]: v.label }), filter: f, value: v.value, not, count: v.count });
/** Those that are the same everywhere, and what was written itself. */
function known(f: ListFilter, like: string, not: boolean): Offer[] {
  const said = like.toLocaleLowerCase();
  const own = said ? f.free?.(like) : null;
  const fixed = f.from === "counted" && f.key === "exposure" ? [] : (f.options ?? []).filter((o) => o.label.toLocaleLowerCase().includes(said) || o.value.startsWith(said));
  return [...fixed, ...(own && !fixed.some((o) => o.value === own.value) ? [own] : [])].map((o) => ({ id: `${f.key}:${o.value}`, label: o.label, filter: f, value: o.value, not }));
}

// ── Choosing one ──
const box = useTemplateRef<{ focus: () => void }>("box");
function take(o: Offer) {
  const { before } = now.value;
  if (o.value === undefined) {
    text.value = `${before}${o.filter.word}:`;
    wanted.value = true;
    return void box.value?.focus();
  }
  text.value = before.trimEnd();
  wanted.value = false;
  const had = o.filter.single ? [] : chosenIn(props.query, o.filter.key).filter((v) => v.replace(/^!/, "") !== o.value);
  send({ ...choose(props.query, o.filter.key, [...had, o.not ? `!${o.value}` : o.value]), q: text.value || undefined });
}
/** What they wrote as filters stands beside the box from now on. */
function enter() {
  const q = filtersIn(props.query, text.value, props.filters);
  text.value = q.q ?? "";
  send(q);
}
watch(wanted, (open) => !open && begun.value?.like && enter());
defineExpose({ focus: () => box.value?.focus() });
</script>

<template>
  <SearchField ref="box" v-model="text" v-model:open="wanted" :items="offers" :label="label" :help="now.word ? undefined : $t('inventory.search.help')" shortcut="/" :maxlength="500" class="w-full sm:w-80 sm:@max-[46rem]/page:w-64" @write="soon" @take="take" @enter="enter">
    <template #item="{ item: o }">
      <template v-if="o.value === undefined">
        <span class="min-w-0 flex-1 truncate">{{ o.label }}</span>
        <span class="shrink-0 font-mono text-xs text-muted">{{ writeFilter(o.filter.word, [o.filter.hint]) }}</span>
      </template>
      <template v-else>
        <span class="min-w-0 flex-1 truncate"><span class="text-muted">{{ o.filter.label }} {{ $t(o.not ? "app.filter.isNot" : "app.filter.is") }}</span> {{ o.label }}</span>
        <span v-if="o.count !== undefined" class="shrink-0 text-xs text-faint tabular-nums">{{ formatNumber(o.count) }}</span>
      </template>
    </template>
  </SearchField>
</template>
