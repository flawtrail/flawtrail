<script setup lang="ts">
import { ADVISORY_MAX, type ReadAdvisory } from "@flawtrail/core";
import { readPorts, readRanges, writeSoftware, type Bounds } from "@flawtrail/core/inventory";
import { Button, TextButton, Checkbox, Dialog, ErrorText, Icon, Select, TextArea, TextField, toast } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// A new vulnerability is announced: which of our hosts have it? The assistant can read the products and versions out of the
// advisory, or somebody writes them. Flawtrail searches, and keeps apart what is affected by its version and what nobody can
// tell. From a finding, the ones that somebody ticks can be linked to it.
const props = defineProps<{
  /** Whose inventory: an id, or "own". */
  customer: string;
  /** Started from this finding. The assistant reads its text then, and what is ticked can be linked to it. */
  findingId?: string;
  /** Whether the assistant is there for this person, here. */
  ai: boolean;
  /** Whether they may share a view with others. */
  shares: boolean;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ linked: []; saved: [] }>();
const { me } = useMe();
type Hosts = InternalApi["/api/inventory/affected"]["get"];
type Host = Hosts["items"][number];

// ── What is vulnerable ──
interface Product {
  id: number;
  kind: "software" | "os";
  names: string;
  versions: string;
}
let last = 0;
const product = (p: Partial<Product> = {}): Product => ({ id: ++last, kind: "software", names: "", versions: "", ...p });
const products = ref<Product[]>([product()]);
const ports = ref("");
const KINDS = (["software", "os"] as const).map((value) => ({ value, label: $t(`inventory.ask.kind.${value}`) }));
/** These mean something in a search, and stand in no name. */
const namesIn = (p: Product) => [...new Set(p.names.replace(/[<>=?"]/g, " ").split(",").map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean))];
const rangesIn = (p: Product) => readRanges(p.versions);
/** 443 and 8000-8999 are ports, and everything else is what a service is called. */
const places = computed(() => {
  const said = ports.value.split(",").map((s) => s.trim()).filter(Boolean);
  return { port: inFilter(said.filter((s) => readPorts(s))) || undefined, service: inFilter(said.filter((s) => !readPorts(s))) || undefined };
});
const wrong = (p: Product) => (rangesIn(p) ? "" : $t("inventory.ask.versionsWrong"));
/** What was understood, so that nobody searches for something else than they mean. */
const understood = (p: Product) => {
  const ranges = rangesIn(p) ?? [];
  return ranges.length ? $t("inventory.ask.versionsAre", { versions: formatList(ranges.map(versionsText), "disjunction") }) : $t("inventory.ask.versionsHelp");
};

// ── Reading it ──
const text = ref("");
const said = shallowRef<ReadAdvisory | null>(null);
const reading = ref(false);
const failed = ref("");
let abort: AbortController | null = null;
async function read() {
  abort?.abort();
  const run = (abort = new AbortController());
  [reading.value, failed.value, said.value] = [true, "", null];
  try {
    let answer: ReadAdvisory | null = null;
    for await (const e of postEvents("/api/ai/advisory", props.findingId ? { findingId: props.findingId } : { text: text.value }, run.signal)) if (e.type === "done") answer = e.data as unknown as ReadAdvisory;
    if (!answer?.products.length) return void (failed.value = $t(answer ? "inventory.ask.noProduct" : "inventory.ask.lost"));
    products.value = answer.products.map((p) => product({ kind: p.kind, names: p.names.join(", "), versions: p.versions }));
    said.value = answer;
    ports.value = "";
    reading.value = false;
    await find();
  } catch (e) {
    if (!run.signal.aborted) failed.value = errorMessage(e);
  } finally {
    if (abort === run) reading.value = false;
  }
}

// ── Looking ──
interface Group {
  key: string;
  sure: boolean;
  kind: Product["kind"];
  title: string;
  help: string;
  list: ListQuery;
  hosts: Hosts;
}
const MOST = 60;
const groups = shallowRef<Group[] | null>(null);
/** How many have it in any version. */
const any = ref(0);
const searching = ref(false);
const ready = computed(() => products.value.some((p) => namesIn(p).length) && products.value.every((p) => rangesIn(p)));
let asked = 0;
async function find() {
  if (!ready.value || searching.value) return;
  const mine = ++asked;
  failed.value = "";
  const sets = KINDS.flatMap(({ value: kind }) => {
    // Software without affected versions is a list of its own: the inventory may well know its version, and the advisory doesn't say.
    const [sure, check, all, names] = [[] as string[], [] as string[], [] as string[], [] as string[]];
    for (const p of products.value.filter((x) => x.kind === kind)) {
      const ranges = rangesIn(p)!;
      for (const name of namesIn(p)) {
        names.push(name);
        const write = (unsure: boolean) => ranges.map((bounds: Bounds) => writeSoftware({ product: name, bounds, unsure }));
        sure.push(...write(false));
        check.push(...write(true));
        if (!ranges.length) all.push(name);
      }
    }
    return names.length ? [{ kind, names, lists: { sure, check, all } }] : [];
  });
  if (sets.some((s) => s.lists.sure.length > MOST || s.names.length > MOST)) return void (failed.value = $t("inventory.ask.tooMany", { count: MOST }));
  searching.value = true;
  try {
    const query = (kind: Product["kind"], values: string[]) => ({ [kind]: inFilter(values), ...places.value });
    const ask = (kind: Product["kind"], values: string[]) => api<Hosts>("/api/inventory/affected", { query: { customer: props.customer, ...query(kind, values) }, quiet: true });
    const both = sets.length > 1;
    const found = await Promise.all(sets.flatMap((s) => (["sure", "check", "all"] as const).filter((which) => s.lists[which].length).map(async (which): Promise<Group> => {
      const values = s.lists[which];
      return { key: `${s.kind} ${which}`, sure: which === "sure", kind: s.kind, title: $t(`inventory.ask.found.${which}`) + (both ? ` (${$t(`inventory.ask.kind.${s.kind}`)})` : ""), help: $t(`inventory.ask.found.${which}Help`), list: { customer: props.customer, ...query(s.kind, values) }, hosts: await ask(s.kind, values) };
    })));
    const has = await Promise.all(sets.map((s) => ask(s.kind, s.names)));
    if (mine !== asked) return;
    groups.value = found;
    any.value = has.reduce((n, h) => n + h.total, 0);
  } catch (e) {
    if (mine === asked) failed.value = errorMessage(e);
  } finally {
    if (mine === asked) searching.value = false;
  }
}
// What is on the page belongs to what stands above it.
watch([products, ports], () => ((groups.value = null), (picked.value = []), asked++, (searching.value = false)), { deep: true, flush: "sync" });

const about = (h: Hosts) =>
  [
    h.exposed ? $t("inventory.ask.found.exposed", { count: h.exposed }) : $t("inventory.ask.found.inside"),
    ...(h.unknown ? [$t("inventory.ask.found.unknown", { count: h.unknown })] : []),
    ...(h.owners?.nobody ? [$t("inventory.ask.found.nobody", { count: h.owners.nobody })] : []),
  ].join(". ");
const owners = (h: Hosts) => [...(h.owners?.most ?? []).map((o) => `${o.name} (${formatNumber(o.count)})`), ...(h.owners?.more ? [$t("inventory.ask.found.more")] : [])].join(", ");
/** What was found on it: nginx 1.24.0 on 443/tcp. */
const what = (h: Host, kind: Product["kind"]) => (kind === "os" ? [{ name: h.os, on: "" }] : h.found.slice(0, 3).map((s) => ({ name: softwareOf(s), on: `${s.port}/${s.transport}` })));

// ── What to do with them ──
const FEW = 8;
/** Groups with all of what came. To choose from, one sees all from the start. */
const whole = ref<string[]>([]);
const rows = (g: Group) => (props.findingId || whole.value.includes(g.key) ? g.hosts.items : g.hosts.items.slice(0, FEW));
const picked = ref<string[]>([]);
const pick = (ids: string[], on: boolean) => (picked.value = on ? [...new Set([...picked.value, ...ids])] : picked.value.filter((id) => !ids.includes(id)));
const chosenOf = (g: Group) => g.hosts.items.filter((h) => picked.value.includes(h.id)).length;
const linking = ref(false);
async function link() {
  linking.value = true;
  try {
    const found = groups.value!.flatMap((g) => g.hosts.items.map((h) => ({ ...h, kind: g.kind })));
    const assets = picked.value.map((assetId) => {
      // One service says where it is. Several are the whole host, which then stands in the finding once.
      const services = new Set(found.filter((h) => h.id === assetId).flatMap((h) => (h.kind === "os" ? [null] : h.found.map((s) => s.id))));
      return { assetId, serviceId: services.size === 1 ? [...services][0]! : null };
    });
    const { linked } = await api<{ linked: number }>(`/api/findings/${props.findingId}/assets/several`, { method: "POST", body: { assets } });
    toast.success($t("inventory.ask.linked", { count: linked }));
    open.value = false;
    emit("linked");
  } catch {
    // Said already, and what was ticked is still here.
  } finally {
    linking.value = false;
  }
}
const saving = ref(false);
const view = shallowRef<Record<string, string | undefined>>({});
const called = ref("");
function save(g: Group) {
  const { customer: _, ...query } = g.list;
  called.value = fromFilter(g.list[g.kind]).map(softwareText).join(", ").slice(0, 80);
  [view.value, saving.value] = [{ ...query, kind: "hosts" }, true];
}

watch(open, (on) => {
  abort?.abort();
  if (!on) return;
  [products.value, ports.value, text.value, said.value, failed.value, whole.value] = [[product()], "", "", null, "", []];
}, { immediate: true });
onBeforeUnmount(() => abort?.abort());
</script>

<template>
  <Dialog v-model:open="open" size="xl" :title="$t('inventory.ask.title')" :description="$t('inventory.ask.help')" stay>
    <div v-if="ai" class="mb-5 border-b border-line pb-5">
      <TextArea v-if="!findingId" v-model="text" :label="$t('inventory.ask.advisory')" :placeholder="$t('inventory.ask.advisoryPlaceholder')" :error="text.length > ADVISORY_MAX ? $t('inventory.ask.tooLong') : undefined" :rows="4" autofocus />
      <div :class="['flex flex-wrap items-center gap-x-3 gap-y-2', !findingId && 'mt-2.5']">
        <Button size="sm" icon="sparkles" :loading="reading" :disabled="!findingId && (!text.trim() || text.length > ADVISORY_MAX)" @click="read">{{ $t(findingId ? "inventory.ask.readFinding" : "inventory.ask.read") }}</Button>
        <p class="min-w-0 flex-1 basis-64 text-xs text-muted">{{ $t(findingId ? "inventory.ask.sentFinding" : "inventory.ask.sent") }}<template v-if="me?.ai?.notice">{{ ` ${me.ai.notice}` }}</template></p>
      </div>
    </div>

    <form class="flex flex-col gap-4" @submit.prevent="find">
      <div v-if="said" class="flex items-start gap-2.5 rounded-md border border-line bg-raised px-3 py-2.5 text-sm" role="status">
        <Icon name="sparkles" :size="15" class="mt-0.5 shrink-0 text-muted" />
        <div class="min-w-0 [overflow-wrap:anywhere]">
          <p class="font-medium text-ink">{{ $t(findingId ? "inventory.ask.readFromFinding" : "inventory.ask.readFrom") }}</p>
          <p v-if="said.why" class="mt-0.5 text-ink-2">{{ said.why }}</p>
          <template v-if="said.check.length">
            <p class="mt-2 text-ink-2">{{ $t("inventory.ask.checkBy") }}</p>
            <ul class="mt-0.5 list-disc pl-5 text-ink-2"><li v-for="c in said.check" :key="c">{{ c }}</li></ul>
          </template>
        </div>
      </div>
      <fieldset v-for="(p, i) in products" :key="p.id" class="grid gap-x-3 gap-y-3 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <legend class="sr-only">{{ $t("inventory.ask.product", { number: i + 1 }) }}</legend>
        <Select v-model="p.kind" :label="$t('inventory.ask.kind.label')" :options="KINDS" />
        <TextField v-model="p.names" :label="$t('inventory.ask.name')" :help="$t('inventory.ask.nameHelp')" placeholder="nginx" translate="no" :maxlength="300" :autofocus="!ai && !i" />
        <TextField v-model="p.versions" :label="$t('inventory.ask.versionsLabel')" :help="said && !p.versions.trim() ? $t('inventory.ask.noVersions') : understood(p)" :error="wrong(p) || undefined" placeholder="1.3.9 - 1.25.3" :maxlength="500" input-class="font-mono text-[0.8125rem]" />
        <Button v-if="products.length > 1" square size="sm" variant="ghost" icon="x" class="sm:mt-6" :aria-label="$t('inventory.ask.removeProduct', { name: p.names || i + 1 })" @click="products.splice(i, 1)" />
      </fieldset>
      <TextField v-model="ports" class="sm:max-w-md" :label="$t('inventory.ask.ports')" :help="said?.ports.length ? $t('inventory.ask.portsNamed', { ports: formatList(said.ports) }) : $t('inventory.ask.portsHelp')" placeholder="443, 8000-8999, ssh" :maxlength="200" />
      <div class="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="primary" icon="search" :loading="searching" :disabled="!ready">{{ $t("inventory.ask.find") }}</Button>
        <Button size="sm" variant="ghost" icon="plus" :disabled="products.length >= 12" @click="products.push(product())">{{ $t("inventory.ask.addProduct") }}</Button>
      </div>
      <ErrorText v-if="failed">{{ failed }}</ErrorText>
    </form>

    <div v-if="groups" class="mt-5 flex flex-col gap-6 border-t border-line pt-5">
      <p v-if="!groups.some((g) => g.hosts.total)" class="text-sm text-ink-2" role="status">{{ any ? $t("inventory.ask.found.others", { count: any }) : $t("inventory.ask.found.nothing") }}</p>
      <template v-else>
        <p class="sr-only" role="status">{{ groups.map((g) => `${g.title}: ${formatNumber(g.hosts.total)}`).join(". ") }}</p>
        <section v-for="g in groups" :key="g.key" :aria-label="g.title">
          <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div class="min-w-0">
              <h3 class="flex items-center gap-2 text-sm font-semibold text-ink"><Icon :name="g.sure ? 'shield-alert' : 'circle-question-mark'" :size="15" :class="g.sure ? 'text-danger' : 'text-muted'" />{{ g.title }}<span class="rounded-full bg-active px-1.5 text-xs font-medium text-ink-2 tabular-nums">{{ formatNumber(g.hosts.total) }}</span></h3>
              <p class="mt-0.5 text-xs text-muted">{{ g.help }}</p>
            </div>
            <div v-if="g.hosts.total" class="flex flex-wrap items-center gap-1">
              <LinkButton :to="listPath(g.list)" size="xs" variant="ghost" icon="list" @click="open = false">{{ $t("inventory.ask.openList") }}</LinkButton>
              <Button size="xs" variant="ghost" icon="bookmark" @click="save(g)">{{ $t("inventory.views.save") }}</Button>
            </div>
          </div>
          <template v-if="g.hosts.total">
            <p class="mt-2 text-sm text-ink-2">{{ about(g.hosts) }}<template v-if="owners(g.hosts)">{{ `. ${$t("inventory.ask.found.owners", { owners: owners(g.hosts) })}` }}</template></p>
            <Checkbox v-if="findingId" class="mt-3 mb-1 px-3" :model-value="chosenOf(g) === g.hosts.items.length" :some="chosenOf(g) > 0" :label="g.hosts.total > g.hosts.items.length ? $t('inventory.ask.selectFirst', { count: g.hosts.items.length }) : $t('inventory.ask.selectAll')" @update:model-value="(on: boolean) => pick(g.hosts.items.map((h) => h.id), on)" />
            <ul class="mt-2 divide-y divide-line rounded-md border border-line">
              <li v-for="h in rows(g)" :key="h.id" class="flex items-start gap-3 px-3 py-2 text-sm">
                <Checkbox v-if="findingId" :model-value="picked.includes(h.id)" :aria-label="h.key" @update:model-value="(on: boolean) => pick([h.id], on)" />
                <div class="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_9rem_minmax(0,0.8fr)]">
                  <span class="min-w-0"><span class="font-mono text-[0.8125rem] text-ink [overflow-wrap:anywhere]">{{ h.key }}</span><span v-if="h.name" class="block truncate text-xs text-muted" :title="h.name">{{ h.name }}</span></span>
                  <span class="min-w-0 text-ink-2 [overflow-wrap:anywhere]"><span v-for="w in what(h, g.kind)" :key="w.name + w.on" class="block">{{ w.name || $t("inventory.ask.found.noName") }}<span v-if="w.on" class="ml-1.5 font-mono text-xs text-muted">{{ w.on }}</span></span></span>
                  <ExposureLabel :exposure="h.exposure" class="self-start" />
                  <span class="min-w-0 truncate text-ink-2" :title="h.owner">{{ h.owner || (g.hosts.owners ? $t("inventory.list.unassigned") : "") }}</span>
                </div>
              </li>
            </ul>
            <TextButton v-if="rows(g).length < g.hosts.items.length" class="mt-2 text-sm text-accent-text hover:underline" @click="whole.push(g.key)">{{ $t("inventory.ask.showMore", { count: g.hosts.items.length - rows(g).length }) }}</TextButton>
            <p v-else-if="g.hosts.total > g.hosts.items.length" class="mt-2 text-xs text-muted">{{ $t("inventory.ask.first", { count: g.hosts.items.length }) }}</p>
          </template>
        </section>
      </template>
    </div>
    <template v-if="findingId && groups?.some((g) => g.hosts.total)" #footer>
      <Button variant="ghost" @click="open = false">{{ $t("app.common.cancel") }}</Button>
      <Button variant="primary" :loading="linking" :disabled="!picked.length" @click="link">{{ picked.length ? $t("inventory.ask.link", { count: picked.length }) : $t("inventory.ask.linkNone") }}</Button>
    </template>
  </Dialog>
  <SaveViewDialog v-model:open="saving" :customer="customer" :query="view" :suggested="called" :shares="shares" @saved="emit('saved')" />
</template>
