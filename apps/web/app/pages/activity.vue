<script setup lang="ts">
import { Button, DatePicker, EmptyState, Icon, Select, Tooltip } from "@flawtrail/ui";
import { useMounted } from "@vueuse/core";
import type { SelectOption } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// The audit log: who did what, when, from where, and through which API
// token. Agents are marked, so their actions never pass for a person's.

useHead({ title: "Audit log" });
definePageMeta({ middleware: [() => (useMe().can("audit.view") ? undefined : navigateTo("/"))] });

type Page = InternalApi["/api/activity"]["get"];
type Row = Page["rows"][number];

const route = useRoute();
const router = useRouter();
const str = (v: unknown) => (typeof v === "string" ? v : "");
const filters = reactive({
  group: str(route.query.group),
  action: str(route.query.action),
  actor: str(route.query.actor),
  engagement: str(route.query.engagement),
  from: str(route.query.from),
  to: str(route.query.to),
});
const params = computed(() => Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as Record<string, string>);
watch(params, (p) => void router.replace({ query: p }));

// Share date-only URLs, but send the same local boundaries to the list and CSV.
const query = computed(() => {
  const q = { ...params.value };
  for (const key of ["from", "to"]) {
    const day = q[key];
    const edge = day && dayEdge(day, key === "from" ? "start" : "end");
    if (edge) q[key] = edge.toISOString();
  }
  return q;
});
const { data, pending, error, refresh } = canFail(await useFetch("/api/activity", { query }));
const timestamp = (s: string) => new Date(s).toLocaleTimeString("en-GB", { timeZone: clock().tz });
const { data: ws, load } = useWorkspace();
onMounted(() => void load().catch(() => null));
const { data: names } = await useFetch("/api/filters", { server: !!filters.engagement, lazy: true });

const extra = ref<Row[]>([]);
const next = ref<string | null>(null);
watch(data, (d) => ((extra.value = []), (next.value = d?.nextCursor ?? null)), { immediate: true });
const rows = computed(() => [...(data.value?.rows ?? []), ...extra.value]);
const loadingMore = ref(false);
async function more() {
  if (!next.value || pending.value || loadingMore.value) return;
  const applied = query.value;
  loadingMore.value = true;
  try {
    const p = await api<Page>("/api/activity", { query: { ...applied, cursor: next.value } });
    if (applied !== query.value) return;
    extra.value.push(...p.rows);
    next.value = p.nextCursor;
  } finally {
    loadingMore.value = false;
  }
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const groupOptions = computed<SelectOption[]>(() => [{ label: "All types", value: "" }, ...(data.value?.filters.groups ?? []).map((g) => ({ label: g.label, value: g.key }))]);
const actionOptions = computed<SelectOption[]>(() => [
  { label: "All actions", value: "" },
  ...(data.value?.filters.actions ?? []).filter((a) => !filters.group || a.group === filters.group).map((a) => ({ label: sentence(a.label), value: a.key })),
]);
// An action from another group would match nothing.
watch(
  () => filters.group,
  () => {
    if (filters.action && !actionOptions.value.some((o) => o.value === filters.action)) filters.action = "";
  },
);
const actorOptions = computed<SelectOption[]>(() => [
  { label: "Anyone", value: "" },
  ...(ws.value?.people ?? []).map((p) => ({ label: p.name, value: p.id, icon: p.kind === "agent" ? "bot" : undefined })),
  ...(ws.value?.agents ?? []).filter((a) => !ws.value?.people.some((p) => p.id === a.id)).map((a) => ({ label: a.name, value: a.id, icon: "bot" })),
]);
const engagementOptions = computed<SelectOption[]>(() => [{ label: "All engagements", value: "" }, ...(names.value?.engagements ?? []).map((e) => ({ label: `${e.code}  ${e.title}`, value: e.id }))]);

function dayLabel(iso: string) {
  const d = daysFrom(iso);
  if (d === 0) return "Today";
  if (d === -1) return "Yesterday";
  const sameYear = dayKey(iso).slice(0, 4) === dayKey(clock().now).slice(0, 4);
  return formatDate(iso, { weekday: "long", day: "numeric", month: "long", year: sameYear ? undefined : "numeric" });
}
const days = computed(() => {
  const out: { label: string; items: Row[] }[] = [];
  for (const e of rows.value) {
    const label = dayLabel(e.createdAt);
    const last = out.at(-1);
    if (last?.label === label) last.items.push(e);
    else out.push({ label, items: [e] });
  }
  return out;
});

const { can } = useMe();
/** An asset, what was imported, the suggestions or the settings: they are all "inventory" in the log. */
function inventoryTarget(action: string, id: string | null, name?: string): { text: string; to?: string } {
  const settings = can("inventory.manage");
  if (action.endsWith("_inventory_source")) return { text: name ?? "", to: settings && id && !action.startsWith("deleted_") ? `/settings/inventory?tab=sources&source=${id}` : undefined };
  if (action === "updated_inventory_settings") return { text: name ?? "all customers", to: settings ? "/settings/inventory" : undefined };
  if (action === "imported_assets") return { text: name ?? "a file", to: id ? `/inventory/sources?run=${id}` : undefined };
  if (action === "reviewed_assets" && !id) return { text: "several assets", to: "/inventory/review" };
  if (action === "used_ai") return { text: $t("inventory.ask.inLog") };
  if (action === "exported_assets" && name === "own") return { text: $t("inventory.side.own") };
  return { text: name ?? "", to: id && action !== "deleted_asset" ? `/inventory/${id}` : undefined };
}
/** What the action was done to, linked when it still exists. */
function target(e: Row): { text: string; code?: string; to?: string } | null {
  if (e.finding) return { text: e.finding.title, code: e.finding.ref ?? undefined, to: `/findings/${e.finding.id}` };
  if (e.engagement && e.entityType === "engagement") return { text: e.engagement.title, code: e.engagement.code, to: `/engagements/${e.engagement.id}` };
  if (e.system && e.entityType === "system") return { text: e.system.name, code: e.system.key, to: `/systems/${e.system.id}` };
  const m = (e.metadata ?? {}) as Record<string, unknown>;
  const name = (m.name ?? m.title ?? m.label ?? m.key) as string | undefined;
  if (e.engagement) return { text: name ? String(name) : e.engagement.title, code: e.engagement.code, to: `/engagements/${e.engagement.id}` };
  const id = e.entityId;
  if (e.entityType === "inventory") return inventoryTarget(e.action, id, name ?? (id && Array.isArray(m.assets) ? String(m.assets[0]) : undefined));
  if (!name) return null;
  const to: Record<string, string | undefined> = {
    theme: id ? `/settings/themes/${id}` : undefined,
    component: id ? `/library/components/${id}` : undefined,
    snippet: "/library/snippets",
    template: "/library/templates",
    inbox: id && can("inbox.triage") ? `/inbox?item=${id}` : undefined,
    finding_template: "/library/templates",
    checklist_template: "/library/checklists",
    field: "/library/fields",
    user: "/settings/people",
    connection: can("agents.manage") ? "/settings/agents" : undefined,
    role: "/settings/roles",
    group: can("users.manage") ? "/settings/groups" : undefined,
    plugin: id && can("plugins.manage") ? `/settings/plugins/${id}` : undefined,
    system: id ? `/systems/${id}` : undefined,
    test_request: id && can("engagements.manage") ? `/engagements?status=asked&ask=${id}` : undefined,
  };
  return { text: String(name), to: /^(deleted|removed)_/.test(e.action) ? undefined : to[e.entityType] };
}

// Metadata in words. Identifiers and the fields the target already shows stay out.
const SKIP = new Set(["name", "title", "label", "key", "number", "code", "retest", "thread", "evidence", "agentId", "entity", "renamedFrom", "from", "to", "until", "sha256", "entry", "of", "startedAt"]);
const LABELS: Record<string, string> = {
  versionLabel: "Version",
  visibility: "Visible to",
  slaAfter: "Due date after",
};
const looksLikeId = (v: string) => /^c[a-z0-9]{20,}$/.test(v);
const human = (k: string) => LABELS[k] ?? sentence(k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toLowerCase());
const word = (v: string) => (/^[a-z_]+$/.test(v) ? v.replace(/_/g, " ") : v);
function details(e: Row): string[] {
  const m = (e.metadata ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (typeof m.from === "string" && typeof m.to === "string") out.push(`From ${word(m.from)} to ${word(m.to)}`);
  if (typeof m.until === "string") out.push(`Until ${formatDate(m.until, { day: "numeric", month: "short", year: "numeric" })}`);
  if (typeof m.renamedFrom === "string") out.push(`Previously ${m.renamedFrom}`);
  if (typeof m.of === "string") out.push(`Logged by ${m.of}`);
  if (/^(?:un)?linked_asset$/.test(e.action) && typeof m.name === "string") out.push(`Asset: ${m.name}`);
  if (typeof m.startedAt === "string") out.push(`From ${formatDate(m.startedAt, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`);
  for (const [k, v] of Object.entries(m)) {
    if (SKIP.has(k) || v === null || v === undefined || v === "") continue;
    let val: string | null = null;
    if (Array.isArray(v)) val = v.filter((x) => (typeof x === "string" && !looksLikeId(x)) || typeof x === "number").map((x) => word(String(x))).join(", ") || null;
    else if (k === "customer" && v === "own") val = $t("inventory.side.own");
    else if (typeof v === "boolean") val = v ? "yes" : "no";
    else if (typeof v === "number") val = v.toLocaleString("en-GB");
    else if (typeof v === "string" && !looksLikeId(v)) val = v.length > 80 ? `${v.slice(0, 80)}…` : word(v);
    if (val) out.push(`${human(k)}: ${val}`);
    if (out.length >= 4) break;
  }
  return out;
}

const mounted = useMounted();
const exportUrl = computed(() => {
  // On a first visit the server doesn't know the time zone of the selected dates.
  if (!mounted.value) return undefined;
  const s = new URLSearchParams(query.value).toString();
  return `/api/activity/export${s ? `?${s}` : ""}`;
});
const hasFilters = computed(() => Object.keys(params.value).length > 0);
function clear() {
  Object.assign(filters, { group: "", action: "", actor: "", engagement: "", from: "", to: "" });
}
</script>

<template>
  <PageBody width="xl">
    <PageHeader title="Audit log" description="Sign-ins and changes, by person, source and time.">
      <Tooltip content="Download the entries that match these filters as CSV">
        <Button variant="secondary" icon="download" :as="'a'" :href="exportUrl" download>Export CSV</Button>
      </Tooltip>
    </PageHeader>

    <div class="mb-3 grid grid-cols-2 items-center gap-2 @2xl/page:grid-cols-4 @5xl/page:grid-cols-[1fr_1.1fr_1fr_1.2fr_16rem_auto]">
      <div class="min-w-0"><Select v-model="filters.group" :options="groupOptions" aria-label="Type of activity" /></div>
      <div class="min-w-0"><Select v-model="filters.action" :options="actionOptions" aria-label="Action" /></div>
      <div class="min-w-0"><Select v-model="filters.actor" :options="actorOptions" aria-label="Person" /></div>
      <div class="min-w-0"><Select v-model="filters.engagement" :options="engagementOptions" aria-label="Engagement" /></div>
      <DatePicker v-model="filters.from" v-model:end="filters.to" range presets aria-label="Date range" placeholder="All dates" class="col-span-2 @5xl/page:col-span-1" />
      <Button v-if="hasFilters" size="sm" variant="ghost" icon="x" class="justify-self-start" @click="clear">Clear</Button>
    </div>

    <p v-if="error?.statusCode === 400" class="text-sm text-danger" role="alert">{{ errorMessage(error, "The audit log couldn't be loaded. Check the dates and try again.") }}</p>
    <LoadFailed v-else-if="error" title="Couldn't load the audit log" :again="refresh" />

    <div :class="['transition-opacity', pending && 'opacity-60']">
      <section v-for="d in days" :key="d.label" class="mb-6">
        <h2 class="sticky top-0 z-[1] bg-bg py-3 text-sm font-semibold text-ink-2">{{ d.label }}</h2>
        <ol class="sk-card sk-below-heading divide-y divide-line px-4">
          <li v-for="e in d.items" :key="e.id" class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 py-3.5 text-sm [overflow-wrap:anywhere] @2xl/page:grid-cols-[auto_minmax(0,1fr)_minmax(12rem,25%)]">
            <div class="flex items-center gap-3 self-start @2xl/page:self-center">
              <time :datetime="e.createdAt" :title="fullDate(e.createdAt)" class="pt-px text-xs tabular-nums text-muted">{{ timestamp(e.createdAt) }}</time>
              <span :class="['hidden size-8 place-items-center rounded-lg @md/page:grid', e.action === 'sign_in_failed' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent']"><Icon :name="e.icon" :size="15" /></span>
            </div>
            <div class="min-w-0">
              <p class="flex flex-wrap items-baseline gap-x-1.5 text-ink-2">
                <span v-if="e.actor" class="inline-flex items-baseline gap-1.5">
                  <Icon v-if="e.actor.kind === 'agent'" name="bot" :size="14" class="translate-y-0.5 text-accent" aria-hidden="true" />
                  <span class="font-medium text-ink">{{ e.actor.name }}</span>
                  <span v-if="e.actor.kind === 'plugin'" class="rounded-xs bg-sunken px-1 text-2xs font-medium text-muted">Plugin</span>
                  <span v-if="e.actor.kind === 'agent'" class="rounded-xs bg-accent-soft px-1 text-2xs font-medium text-accent">Agent</span>
                </span>
                <span v-else class="font-medium text-ink">Someone</span>
                <span :class="e.action === 'sign_in_failed' ? 'text-danger' : ''">{{ e.label }}</span>
                <template v-if="target(e)">
                  <RefTag v-if="target(e)!.code" :value="target(e)!.code" muted />
                  <NuxtLink v-if="target(e)!.to" :to="target(e)!.to!" class="font-medium text-ink hover:underline hover:underline-offset-4">{{ target(e)!.text }}</NuxtLink>
                  <span v-else class="font-medium text-ink">{{ target(e)!.text }}</span>
                </template>
              </p>
              <p v-if="details(e).length || e.token" class="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                <span v-if="e.token" class="inline-flex items-center gap-1">
                  <Icon :name="e.token.app ? 'plug' : 'key-round'" :size="12" />Via {{ e.token.app ? "connected app" : "API key" }}<span v-if="e.token.name">{{ ` ${e.token.name}` }}</span>
                  <span v-if="e.token.prefix" class="font-mono text-[0.6875rem]">{{ e.token.prefix }}…</span>
                </span>
                <span v-for="x in details(e)" :key="x">{{ x }}</span>
              </p>
            </div>
            <div class="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted @2xl/page:col-start-3 @2xl/page:flex-col @2xl/page:items-end">
              <div v-if="e.ip" class="flex max-w-full items-center gap-1.5">
                <span>IP</span><code class="min-w-0 select-all text-ink-2">{{ e.ip }}</code>
                <span v-if="e.ip === '127.0.0.1' || e.ip === '::1'" class="rounded bg-sunken px-1.5 py-0.5 text-2xs font-medium">Local</span>
              </div>
              <span v-else class="text-faint">IP not recorded</span>
              <span v-if="e.request" class="inline-flex flex-wrap items-center gap-x-2">
                {{ e.request.device }} <code class="text-[0.6875rem] text-muted">{{ e.request.method }}</code>
              </span>
            </div>
          </li>
        </ol>
      </section>
    </div>

    <EmptyState
      v-if="data && !rows.length && !pending && !error"
      icon="activity"
      compact
      :title="hasFilters ? 'No entries match these filters' : 'No entries yet'"
      :description="hasFilters ? 'Choose a wider date range or clear a filter.' : 'Sign-ins, changes and agent submissions are recorded here.'"
    >
      <Button v-if="hasFilters" size="sm" variant="secondary" @click="clear">Clear filters</Button>
    </EmptyState>
    <div v-if="next" class="flex justify-center py-4">
      <Button variant="secondary" size="sm" :loading="loadingMore" @click="more">Load older entries</Button>
    </div>
  </PageBody>
</template>
