<script setup lang="ts">
import { Badge, Button, CodeEditor, Icon, LoadingText, Menu, type MenuEntry, Select, Tabs, TextField, type Tone } from "@flawtrail/ui";
import { useMediaQuery } from "@vueuse/core";

const props = defineProps<{ asset: AssetDetail }>();
type Part = "overview" | "sample" | "schema" | "history";
const narrow = useMediaQuery("(max-width: 767px)");
const query = ref("");
const method = ref("all");
const page = ref(1);
const per = 12;
const picked = ref("");
const part = ref<Part>("overview");
const pane = ref<HTMLElement>();
const all = computed(() => props.asset.services.flatMap(s => s.endpoints.filter(e => e.method).map(e => ({
  ...e, method: e.method!, status: e.responses?.at(-1)?.status,
  address: (e.host || props.asset.hostname || props.asset.key) + ":" + s.port,
  source: e.routeSource || s.source,
}))));
const methods = computed(() => [
  { value: "all", label: $t("inventory.routes.methods") },
  ...[...new Set(all.value.map((e) => e.method))].sort().map((value) => ({ value, label: value })),
]);
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  return all.value.filter(e => (method.value === "all" || e.method === method.value) && (!q || [e.path, e.address, e.summary, e.method].join(" ").toLowerCase().includes(q)));
});
const rows = computed(() => filtered.value.slice((page.value - 1) * per, page.value * per));
const item = computed(() => rows.value.find(e => e.id === picked.value) ?? rows.value[0]);
const tabs = computed(() => [
  { value: "overview", label: $t("inventory.routes.overview") },
  ...(item.value?.hasSchema ? [{ value: "schema", label: $t("inventory.routes.schema") }] : []),
  ...(item.value?.hasSample ? [{ value: "sample", label: $t("inventory.routes.sample") }] : []),
  ...(item.value?.revision ? [{ value: "history", label: $t("inventory.routes.history") }] : []),
]);
const tones: Record<string, Tone> = { GET: "success", POST: "accent", PUT: "warning", PATCH: "warning", DELETE: "danger" };
type Attachment = { at?: string; text: string; version?: number };
const attachment = shallowRef<Attachment>();
const url = computed(() => `/api/inventory/assets/${props.asset.id}/routes/${item.value?.id}`);
const downloads = computed<MenuEntry[]>(() => {
  const version = attachment.value?.version;
  const row = item.value;
  if (!row || !version) return [];
  return [
    { icon: "file-code-2", label: $t("inventory.routes.saveVersion", { v: version }), description: row.method + " " + row.path, onSelect: () => downloadFile(url.value + "?part=download&version=" + version) },
    { icon: "braces", label: $t("inventory.routes.full"), description: $t("inventory.routes.fullHelp", { host: row.address }), onSelect: () => downloadFile(url.value + "?part=openapi") },
  ];
});
const failed = ref(false);
let request = 0;
async function load() {
  const current = ++request;
  failed.value = false;
  attachment.value = undefined;
  const e = item.value;
  if (!e || part.value === "overview" || part.value === "history" || !tabs.value.some(t => t.value === part.value)) return;
  try {
    const result = await api<Attachment>(url.value, { query: { part: part.value }, quiet: true });
    if (request === current) attachment.value = result;
  } catch {
    if (request === current) failed.value = true;
  }
}
function clearFilters() {
  query.value = "";
  method.value = "all";
}
function select(id: string) {
  picked.value = id;
  part.value = "overview";
  if (id && narrow.value) nextTick(() => {
    pane.value?.focus({ preventScroll: true });
    pane.value?.scrollIntoView({ block: "start" });
  });
}
function back() {
  const id = picked.value;
  select("");
  nextTick(() => document.getElementById("operation-" + id)?.focus());
}
watch([query, method], () => { page.value = 1; picked.value = ""; });
watch(page, () => { picked.value = ""; });
watch(() => item.value?.id, () => { part.value = "overview"; });
watch([item, part], load);
</script>

<template>
  <AssetApiDocuments v-if="asset.may.inside && (!narrow || !picked)" :asset="asset" />
  <section v-if="all.length" class="routes" :class="{ drill: picked && item }" :aria-label="$t('inventory.routes.title')">
    <div class="route-list">
      <div class="mb-3 flex items-center gap-2.5">
        <TextField v-model="query" type="search" icon="search" class="min-w-0 flex-1" :placeholder="$t('inventory.routes.find')" :aria-label="$t('inventory.routes.find')" />
        <Select v-model="method" class="min-w-0 w-36 max-w-[46%]" :aria-label="$t('inventory.routes.method')" :options="methods" />
      </div>
      <div v-if="rows.length" class="overflow-hidden rounded-xl border border-line bg-panel">
        <button v-for="r in rows" :id="'operation-' + r.id" :key="r.id" type="button" class="operation" :aria-pressed="item?.id === r.id && (!narrow || !!picked)" @click="select(r.id)">
          <Badge class="verb" :tone="tones[r.method]">{{ r.method }}</Badge>
          <span class="min-w-0">
            <span class="block truncate font-mono text-[0.8125rem] font-semibold text-ink" :title="r.path">{{ r.path }}</span>
            <span class="mt-1 flex items-center gap-1.5 truncate text-xs text-muted">
              <Icon v-if="r.auth === 'required'" name="lock" :size="12" />
              <span v-if="r.routeState && r.routeState !== 'observed'" class="truncate text-warning">{{ $t(`inventory.routes.${r.routeState}`) }}</span>
              <span v-else class="truncate">{{ r.summary || r.address }}</span>
            </span>
          </span>
          <span class="badges flex items-center gap-2">
            <Icon v-if="r.hasSchema" name="file-code-2" :size="14" class="text-muted" :title="$t('inventory.routes.schema')" />
            <Icon v-if="r.hasSample" name="braces" :size="14" class="text-muted" :title="$t('inventory.routes.sample')" />
            <span v-if="r.status" class="font-mono text-xs font-semibold" :class="r.status >= 400 ? 'text-warning' : r.status < 300 ? 'text-success' : 'text-muted'">{{ r.status }}</span>
            <Icon name="chevron-right" class="text-muted" :size="15" />
          </span>
        </button>
      </div>
      <div v-else class="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
        <p class="mb-2">{{ $t("inventory.routes.empty") }}</p>
        <Button size="sm" variant="ghost" @click="clearFilters">{{ $t("inventory.routes.clear") }}</Button>
      </div>
      <InventoryPager :page="page" :per="per" :total="filtered.length" @change="page = $event" />
    </div>

    <article v-if="item" ref="pane" tabindex="-1" class="route-info min-w-0 rounded-xl border border-line bg-panel">
      <div class="p-4 pb-3">
        <Button class="mb-3 md:hidden" size="sm" variant="ghost" icon="arrow-left" @click="back">{{ $t("inventory.routes.back") }}</Button>
        <div class="flex items-center gap-2">
          <Badge class="verb" :tone="tones[item.method]">{{ item.method }}</Badge>
          <h2 class="min-w-0 grow font-mono text-sm font-semibold break-all text-ink">{{ item.path }}</h2>
          <Button square size="sm" variant="ghost" icon="copy" :aria-label="$t('inventory.routes.copy')" @click="copyText(item.method + ' ' + item.path)" />
        </div>
        <div class="mt-2 text-xs break-all text-muted">{{ item.address }}</div>
        <div v-if="item.routeState && item.routeState !== 'observed'" class="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge :tone="item.routeState === 'removed' ? 'danger' : 'warning'">{{ $t(`inventory.routes.${item.routeState}`) }}</Badge>
          <span v-if="item.reportedAt">{{ fullDate(item.reportedAt) }}</span>
        </div>
        <p v-if="item.summary" class="mt-3 text-sm font-medium text-ink-2 [overflow-wrap:anywhere]">{{ item.summary }}</p>
      </div>
      <Tabs v-if="tabs.length > 1" v-model="part" :tabs="tabs" :aria-label="$t('inventory.routes.route')" list-class="px-4!" />
      <div v-if="part === 'overview'" class="p-4 pt-2">
        <dl class="divide-y divide-line text-[0.8125rem]">
          <div><dt>{{ $t("inventory.routes.status") }}</dt><dd><span v-if="item.status" class="inline-flex items-center gap-2 font-mono" :class="item.status >= 400 ? 'text-warning' : item.status < 300 ? 'text-success' : 'text-muted'"><span class="size-1.5 rounded-full bg-current" />{{ item.status }} {{ item.responses?.at(-1)?.reason }}</span><template v-else>{{ $t("inventory.routes.noStatus") }}</template></dd></div>
          <div><dt>{{ $t("inventory.routes.auth") }}</dt><dd>{{ $t(`inventory.routes.${item.auth || 'unknown'}`) }}</dd></div>
          <div v-if="item.apiVersion"><dt>{{ $t("inventory.routes.version") }}</dt><dd>{{ item.apiVersion }}</dd></div>
          <div v-if="item.source"><dt>{{ $t("inventory.routes.source") }}</dt><dd>{{ item.source }}</dd></div>
          <div><dt>{{ $t("inventory.routes.first") }}</dt><dd :title="fullDate(item.firstSeenAt)">{{ timeAgo(item.firstSeenAt) }}</dd></div>
          <div><dt>{{ $t("inventory.routes.last") }}</dt><dd :title="fullDate(item.lastSeenAt)">{{ timeAgo(item.lastSeenAt) }}</dd></div>
        </dl>
      </div>
      <AssetRouteHistory v-else-if="part === 'history'" :key="item.id" :url="url" :route="item.method + ' ' + item.path + ' · ' + item.address" :may-export="asset.may.export" />
      <div v-else class="p-4">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted">
          <span>{{ part === "schema" ? $t("inventory.routes.operation") : $t("inventory.routes.json") }}</span>
          <Menu v-if="part === 'schema' && asset.may.export && downloads.length" :items="downloads" placement="bottom-end" width="w-72">
            <Button size="sm" icon="file-down">{{ $t("app.common.download") }}</Button>
          </Menu>
          <span v-else class="flex items-center gap-1"><Icon name="lock" :size="12" />{{ $t("inventory.routes.restricted") }}</span>
        </div>
        <p v-if="failed" role="alert" class="text-sm text-danger">{{ $t("inventory.routes.loadError") }} <Button variant="ghost" size="sm" @click="load">{{ $t("inventory.routes.again") }}</Button></p>
        <template v-else-if="attachment">
          <CodeEditor :key="item.id + part" :model-value="attachment.text" language="json" readonly min-height="6rem" :aria-label="part === 'schema' ? $t('inventory.routes.operation') : $t('inventory.routes.json')" class="sk-scroll max-h-[min(48dvh,28rem)]" />
          <p v-if="attachment.at" class="mt-3 text-xs text-muted" :title="fullDate(attachment.at)">{{ $t("inventory.routes.captured", { when: timeAgo(attachment.at) }) }}</p>
          <p class="mt-2 text-xs leading-relaxed text-muted">{{ part === "schema" ? $t("inventory.routes.schemaHelp") : $t("inventory.routes.notice") }}</p>
        </template>
        <LoadingText v-else>{{ $t("app.filter.loading") }}</LoadingText>
      </div>
    </article>
  </section>
</template>

<style scoped>
.routes{display:grid;grid-template-columns:minmax(0,1.24fr) minmax(min(19.5rem,48%),1fr);align-items:start;gap:1.25rem}
.route-list{min-width:0;container-type:inline-size}
@container(max-width:24rem){.badges>:not(span,:last-child){display:none}}
.route-info{scroll-margin-top:9.5rem}
@media(min-width:768px) and (min-height:780px){.route-info{position:sticky;top:5rem}}
.operation{display:grid;grid-template-columns:4.125rem minmax(0,1fr) auto;align-items:center;gap:.8rem;text-align:left;padding:.8rem 1rem;width:100%;border-bottom:1px solid var(--sk-line);cursor:pointer}
.operation:last-child{border-bottom:none}
.operation:focus-visible{outline-offset:-3px}
.operation:hover{background:var(--sk-hover)}
.operation[aria-pressed=true] .verb{background:var(--sk-panel)}
.operation[aria-pressed=true]{background:color-mix(in srgb,var(--sk-accent) 6%,var(--sk-panel));box-shadow:inset 3px 0 var(--sk-accent)}
.verb{min-width:3.5rem;justify-content:center;font-family:var(--font-mono);font-weight:600;height:1.5rem}
dl div{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;padding:.73rem 0}
dt{color:var(--sk-muted)}
dd{max-width:60%;text-align:right;font-weight:500;color:var(--sk-ink);overflow-wrap:anywhere}
@media(max-width:767px){
 .routes{display:block}.route-info,.drill .route-list{display:none}.drill .route-info{display:block}
 .operation{gap:.5rem;padding:.75rem}
 .route-info{min-height:calc(100dvh - 13.5rem)}
}
</style>
