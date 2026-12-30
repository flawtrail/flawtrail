<script setup lang="ts">
import { ENGAGEMENT_STATUS_META, type EngagementStatus } from "@flawtrail/core";
import { Button, Icon, Menu, Tooltip, toast, type MenuEntry } from "@flawtrail/ui";
import { useIntervalFn } from "@vueuse/core";

// The engagement workspace: one header, the tabs of the work, and the tab
// itself below. The team sees everything; system owners see the delivered
// report and the findings released to them. While it is locked away there are no tabs,
// only what is left of it.

const route = useRoute();
const { can } = useMe();
const id = computed(() => String(route.params.id));
const { data, refresh } = mustLoad(await useFetch<EngagementDetail>(() => `/api/engagements/${id.value}`, { key: `engagement-${id.value}` }));
provide(ENGAGEMENT_KEY, { engagement: data as Ref<EngagementDetail | null>, refresh: async () => void (await refresh()) });

const e = computed(() => data.value!);
const full = computed(() => e.value.access.view === "full");
const base = computed(() => `/engagements/${id.value}`);
useHead(() => ({ title: `${e.value.code} ${e.value.title}` }));

// The worker locks and unlocks it, which takes a while.
const lock = computed(() => e.value.lock);
const locking = ref(false);
const unlocking = ref(false);
const keeping = ref(false);
const working = computed(() => ["locking", "unlocking"].includes(lock.value.state));
useIntervalFn(() => void (working.value && document.visibilityState === "visible" && refresh()), 3000);

const { plugins, views: pluginViews } = usePlugins();
const tabs = computed(() => {
  if (lock.value.away) return [];
  const f = e.value.findings;
  const t: { to: string; label: string; icon: string; count?: number; exact?: boolean }[] = [
    { to: base.value, label: "Overview", icon: "gauge", exact: true },
    { to: `${base.value}/findings`, label: "Findings", icon: "bug", count: f.total },
  ];
  if (full.value) {
    t.push({ to: `${base.value}/triage`, label: "Triage", icon: "inbox", count: f.triage });
    t.push({ to: `${base.value}/report`, label: "Report", icon: "file-text" });
    t.push({ to: `${base.value}/paths`, label: "Attack paths", icon: "route", count: e.value.counts.attackPaths });
    t.push({ to: `${base.value}/scope`, label: "Scope", icon: "crosshair", count: e.value.scope.length });
    t.push({ to: `${base.value}/checklists`, label: "Checklists", icon: "list-checks" });
    t.push({ to: `${base.value}/journal`, label: "Journal", icon: "notebook-pen", count: e.value.counts.openLeads });
  } else {
    t.push({ to: `${base.value}/report`, label: "Report", icon: "file-text" });
  }
  if (!e.value.pluginsExcluded) for (const { plugin, view } of pluginViews("engagement", full.value)) t.push({ to: `${base.value}/plugins/${plugin.id}/${view.id}`, label: view.title, icon: view.icon });
  if (full.value) t.push({ to: `${base.value}/settings`, label: "Settings", icon: "settings" });
  return t;
});
const active = (t: { to: string; exact?: boolean }) => (t.exact ? route.path === t.to : route.path === t.to || route.path.startsWith(`${t.to}/`));

// The one next step for the engagement, by status.
const next = computed(() => {
  if (lock.value.away || !e.value.access.canManage && !e.value.access.canDeliver) return null;
  switch (e.value.status) {
    case "planned":
      return e.value.access.canManage ? { label: "Start testing", short: "Start", status: "active", icon: "play" } : null;
    case "active":
      return e.value.access.canManage ? { label: "Move to reporting", short: "To reporting", status: "reporting", icon: "file-text" } : null;
    case "reporting":
      return e.value.access.canDeliver ? { label: "Deliver report", short: "Deliver", to: `${base.value}/report?deliver=1`, icon: "send" } : null;
    default:
      return null;
  }
});

async function setStatus(status: string) {
  await api(`/api/engagements/${id.value}/status`, { method: "POST", body: { status } });
  toast.success(`Engagement is now ${ENGAGEMENT_STATUS_META[status as EngagementStatus].label.toLowerCase()}.`);
  await refresh();
}

const menu = computed<MenuEntry[]>(() => {
  const m: MenuEntry[] = [];
  if (lock.value.away) return m;
  if (e.value.access.canManage) {
    const moves: Record<string, string[]> = { planned: ["cancelled"], active: ["planned", "cancelled"], reporting: ["active", "cancelled"], delivered: ["reporting", "closed"], closed: ["delivered"], cancelled: ["planned"] };
    for (const s of moves[e.value.status] ?? []) {
      m.push({ label: s === "closed" ? "Close engagement" : s === "cancelled" ? "Cancel engagement" : `Move back to ${ENGAGEMENT_STATUS_META[s as EngagementStatus].label.toLowerCase()}`, icon: s === "cancelled" ? "circle-slash" : "rotate-ccw", onSelect: () => setStatus(s) });
    }
  }
  if (e.value.again?.may) m.push({ label: "Request a new test", icon: "repeat", description: "Opens the request form, filled in from this engagement", onSelect: () => navigateTo(`/ask?again=${id.value}`) });
  if (full.value) {
    m.push({ label: "Export findings as CSV", icon: "sheet", onSelect: () => window.open(`/api/insights/export?engagement=${id.value}`, "_blank") });
    m.push({ label: "Download findings", icon: "file-down", description: "As Markdown files with evidence", onSelect: () => window.open(`/api/engagements/${id.value}/findings/export`, "_blank") });
  }
  if (lock.value.canLock) m.push({ label: "Lock…", icon: "lock-keyhole", description: "Encrypt the engagement with a passphrase", onSelect: () => (locking.value = true) });
  if (e.value.pluginsExcluded) return m;
  if (full.value) for (const p of plugins.value) for (const x of p.exporters) m.push({ label: x.label, icon: x.icon, description: x.description, onSelect: () => exportWith(p, x) });
  const { access } = e.value;
  const buttons = pluginMenu(plugins.value, "engagement", { engagementId: id.value }, { can: (a) => a.who === "view" || (a.who === "edit" ? access.canWrite : can("remediation.manage")), done: refresh });
  if (buttons.length) m.push({ separator: true }, ...buttons);
  return m;
});

async function exportWith(p: PluginUi, x: PluginUi["exporters"][number]) {
  const t = toast.loading(`${x.label}…`, { description: p.name });
  try {
    await downloadFrom(`/api/engagements/${id.value}/exports`, { plugin: p.id, exporter: x.id });
  } catch (err) {
    toast.error(errorMessage(err), { description: p.name });
  } finally {
    toast.dismiss(t);
  }
}

const dates = computed(() => {
  const s = e.value.startDate, en = e.value.endDate;
  if (!s && !en) return "Dates not set";
  const f = (d: string) => formatDate(d, { day: "numeric", month: "short" });
  return `${s ? f(s) : "?"} – ${en ? formatDate(en, { day: "numeric", month: "short", year: "numeric" }) : "?"}`;
});
const lead = computed(() => e.value.team.find((m) => m.role === "lead"));
const noTopBar = inject<Ref<boolean>>("full-bleed", ref(false));
const fullBleed = computed(() => route.path.startsWith(`${base.value}/report`) || route.path.startsWith(`${base.value}/plugins/`) || /\/findings\/[^/]+$/.test(route.path));
// Keep the selected tab in view on phones. Secondary pages share the
// fourth slot with Report and remain reachable from the overflow menu.
const overview = computed(() => route.path === base.value);
/** On a phone one line is enough above a finding, which has a bar and a menu of its own. */
const inFinding = computed(() => !!route.params.fid);
const fourthTab = computed(() => tabs.value.slice(3).find(active) ?? tabs.value[3]);
const moreTabs = computed<MenuEntry[]>(() => tabs.value.slice(3)
  .filter((t) => t !== fourthTab.value)
  .map((t) => ({ label: t.label, icon: t.icon, onSelect: () => navigateTo(t.to) })));
// One filled button on a screen, for what one is looking at. That is this step
// where the page is about the whole engagement. The other tabs have a button of
// their own, so there it stays in its place, but quiet.
const stepVariant = computed(() => (overview.value || route.path === `${base.value}/report` ? "primary" : "secondary"));
const tabBar = ref<HTMLElement | null>(null);
function revealTab() {
  const bar = tabBar.value;
  const current = bar?.querySelector<HTMLElement>('[aria-current="page"]');
  if (!bar || !current) return;
  const left = current.offsetLeft;
  if (left < bar.scrollLeft || left + current.offsetWidth > bar.scrollLeft + bar.clientWidth) {
    bar.scrollLeft = left - (bar.clientWidth - current.offsetWidth) / 2;
  }
}
onMounted(revealTab);
watch(() => route.path, revealTab, { flush: "post" });
function toggleNavigation() {
  window.dispatchEvent(new Event("sk:toggle-sidebar"));
}
</script>

<template>
  <div v-if="data" class="flex h-full flex-col">
    <header class="eng-header @container/eng shrink-0 border-b border-line bg-panel">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 xl:px-9" :class="[!fullBleed && overview && 'sm:pt-5', !overview && 'lg:py-2', inFinding && 'max-sm:pt-2 max-sm:pb-0']">
        <button v-if="noTopBar" type="button" class="sk-icon-button -ml-2" aria-label="Toggle navigation" @click="toggleNavigation">
          <Icon name="panel-left" :size="18" />
        </button>
        <div class="min-w-0 flex-1" :class="overview && 'max-sm:basis-2/3'">
          <nav class="flex items-center gap-1.5 text-xs text-muted" :class="!overview && 'max-sm:hidden lg:hidden'" aria-label="Breadcrumb">
            <NuxtLink to="/engagements" class="hover:text-ink">Engagements</NuxtLink>
            <Icon name="chevron-right" :size="12" class="text-faint" />
            <RefTag :value="e.code" muted />
          </nav>
          <div class="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1" :class="!overview && 'lg:mt-0'">
            <NuxtLink v-if="!overview" to="/engagements" class="hidden items-center gap-2 text-muted hover:text-accent lg:flex">
              <span class="sr-only">Back to engagements from</span>
              <RefTag :value="e.code" muted />
              <Icon name="chevron-right" :size="13" />
            </NuxtLink>
            <h1 class="font-display text-xl font-extrabold tracking-[-.035em] text-ink max-sm:text-lg max-sm:leading-tight max-sm:[overflow-wrap:anywhere] sm:truncate" :class="[overview && 'sm:text-2xl', inFinding ? 'max-sm:line-clamp-1 max-sm:text-sm max-sm:font-semibold max-sm:tracking-normal max-sm:text-muted' : 'max-sm:line-clamp-2']" :title="e.title">{{ e.title }}</h1>
            <EngagementStatusBadge :status="e.status" :class="!overview && 'max-sm:hidden'" />
            <LockedMark v-if="lock.away" />
          </div>
          <p v-if="!fullBleed" :class="!overview && 'max-sm:hidden'" class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <NuxtLink v-if="e.customer" :to="`/customers/${e.customer.id}`" class="inline-flex items-center gap-1.5 font-medium text-ink-2 hover:text-ink hover:underline"><Icon name="building-2" :size="14" class="text-muted" />{{ e.customer.name }}</NuxtLink>
            <span class="inline-flex items-center gap-1.5"><Icon :name="engagementTypeMeta(e.type).icon" :size="14" />{{ engagementTypeMeta(e.type).label }}</span>
            <span class="inline-flex items-center gap-1.5"><Icon name="calendar-days" :size="14" />{{ dates }}</span>
            <span v-if="lead" class="inline-flex items-center gap-1.5"><Icon name="user-round" :size="14" />{{ lead.name }}</span>
            <span v-if="e.vendor" class="inline-flex items-center gap-1.5"><Icon name="handshake" :size="14" />{{ e.vendor.name }}</span>
          </p>
        </div>
        <div class="ml-auto flex flex-wrap items-center gap-2" :class="[!overview && 'max-sm:gap-0', inFinding && 'max-sm:hidden', overview && next && 'max-sm:w-full']">
          <Tooltip v-if="full && e.findings.overdue" :content="`${e.findings.overdue} released findings are overdue`">
            <span class="inline-flex items-center gap-1 text-xs font-semibold text-danger"><Icon name="alarm-clock" :size="14" />{{ e.findings.overdue }} overdue</span>
          </Tooltip>
          <template v-if="next">
            <LinkButton v-if="'to' in next && next.to" :to="next.to" :variant="stepVariant" size="sm" :icon="next.icon" :aria-label="next.label" :class="overview && 'max-sm:flex-1'">
              <span :class="!overview && 'max-sm:hidden'">{{ next.label }}</span>
              <span v-if="!overview" class="sm:hidden">{{ next.short }}</span>
            </LinkButton>
            <Button v-else :variant="stepVariant" size="sm" :icon="next.icon" :aria-label="next.label" :class="overview && 'max-sm:flex-1'" @click="setStatus((next as { status: string }).status)">
              <span :class="!overview && 'max-sm:hidden'">{{ next.label }}</span>
              <span v-if="!overview" class="sm:hidden">{{ next.short }}</span>
            </Button>
          </template>
          <Menu v-if="menu.length" :items="menu" placement="bottom-end" width="15rem">
            <Button variant="ghost" size="sm" icon="ellipsis" square class="max-sm:size-9" aria-label="More actions" />
          </Menu>
        </div>
      </div>
      <nav v-if="tabs.length" ref="tabBar" class="sk-scroll relative flex gap-1 overflow-x-auto @max-[54rem]/eng:lg:gap-0.5 px-2 sm:px-4 lg:px-6 xl:px-9 lg:[&>:first-child]:-ml-1.5 @[54rem]/eng:lg:[&>:first-child]:-ml-2 @[63rem]/eng:[&>:first-child]:-ml-3" aria-label="Engagement">
        <NuxtLink
          v-for="(t, index) in tabs"
          :key="t.to"
          :to="t.to"
          class="relative flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-t-md px-1 text-xs transition-colors hover:bg-hover max-lg:grow max-[360px]:px-0.5 sm:gap-2 lg:px-1.5 sm:text-sm @[54rem]/eng:lg:px-2 @[63rem]/eng:px-3"
          :class="[
            index >= 3 && t !== fourthTab && 'max-lg:hidden',
            active(t) ? 'font-semibold text-accent after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent' : 'font-medium text-muted hover:text-ink',
          ]"
          :aria-current="active(t) ? 'page' : undefined"
        >
          <Icon :name="t.icon" :size="15" class="max-lg:hidden @max-[70rem]/eng:hidden" />
          {{ t.label }}
          <span v-if="t.count" class="max-lg:hidden rounded-md px-1.5 text-2xs font-semibold leading-[1.125rem] tabular-nums" :class="active(t) ? 'bg-active' : 'bg-sunken text-muted'">{{ t.count }}</span>
        </NuxtLink>
        <Menu v-if="moreTabs.length" :items="moreTabs" placement="bottom-end">
          <button type="button" class="sk-icon-button self-center lg:hidden" aria-label="More engagement tabs">
            <Icon name="chevron-down" :size="17" />
          </button>
        </Menu>
      </nav>
    </header>
    <EngLockBar :engagement="e" :overview="overview" @changed="refresh()" @keep-open="unlocking = true" @keep-longer="keeping = true" />
    <div class="min-h-0 flex-1 overflow-hidden">
      <EngLockedView v-if="lock.away" :engagement="e" @unlock="unlocking = true" />
      <NuxtPage v-else />
    </div>
    <EngLockDialog v-model:open="locking" :engagement="e" @locked="refresh()" />
    <EngUnlockDialog v-model:open="unlocking" :engagement="e" @unlocking="refresh()" />
    <EngKeepDialog v-model:open="keeping" :engagement="{ id: e.id, code: e.code, keepUntil: e.cleanUp?.keepUntil ?? null, keepReason: e.cleanUp?.keepReason ?? '' }" @saved="refresh()" />
  </div>
</template>
