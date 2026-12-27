<script setup lang="ts">
import { Menu, type MenuEntry } from "@flawtrail/ui";

// What waits for a tester or a reviewer, in one list that can be narrowed down.
type Queue = WidgetOf<"queue">;
const props = defineProps<{ queues: Queue["queues"]; counts: Queue["counts"]; triage: Queue["triage"]; requests: Queue["requests"]; asks: Queue["asks"] }>();
const groups = [
  { key: "review", label: $t("home.queue.review"), icon: "file-check-2", tone: "bg-info-soft text-info" },
  { key: "changes", label: $t("home.queue.changes"), icon: "pencil-line", tone: "bg-warning-soft text-warning" },
  { key: "retests", label: $t("home.queue.retest"), icon: "repeat", tone: "bg-success-soft text-success" },
] as const;
const filter = ref("all");
const filters = computed(() => [
  { key: "all", label: $t("home.queue.all"), count: props.counts.requests + props.counts.asks + (props.counts.inbox ? 1 : 0) + props.triage.length + props.counts.review + props.counts.changes + props.counts.retests },
  { key: "requests", label: $t("home.queue.asked"), count: props.counts.requests },
  { key: "asks", label: $t("home.queue.tests"), count: props.counts.asks },
  { key: "inbox", label: $t("app.menu.inbox"), count: props.counts.inbox ? 1 : 0 },
  { key: "triage", label: $t("terms.findingState.triage.label"), count: props.triage.length },
  ...groups.map(({ key, label }) => ({ key, label, count: props.counts[key] })),
].filter((f) => f.count));
const selected = computed(() => filters.value.find((f) => f.key === filter.value) ?? filters.value[0]);
const menu = computed<MenuEntry[]>(() => filters.value.map((f) => ({
  label: f.label, checked: selected.value?.key === f.key, onSelect: () => filter.value = f.key,
})));
const includes = (key: string) => selected.value?.key === "all" || selected.value?.key === key;
const visibleGroups = computed(() => groups.filter((g) => includes(g.key) && props.queues[g.key].length));
</script>

<template>
  <section class="sk-card overflow-hidden" aria-labelledby="h-waiting">
    <div class="flex min-h-16 flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
      <h2 id="h-waiting" class="sk-card-title">
        {{ $t("home.widgets.queue.label") }}
        <span v-if="selected" class="inline-grid min-w-6 place-items-center rounded-full bg-accent px-1.5 font-sans text-xs font-semibold leading-6 text-accent-ink" aria-live="polite">{{ selected.count }}</span>
      </h2>
      <Menu v-if="filters.length > 2" :items="menu" placement="bottom-end">
        <button type="button" class="flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-ink-2 hover:bg-hover">
          <Icon name="list-filter" :size="14" />{{ selected?.label }} <Icon name="chevron-down" :size="13" />
        </button>
      </Menu>
    </div>
    <ul v-if="selected" class="border-t border-line">
      <template v-if="includes('requests')">
        <li v-for="r in requests" :key="r.id">
          <NuxtLink :to="{ path: '/requests', query: { read: r.id } }" class="task">
            <span class="task-icon bg-warning-soft text-warning"><Icon name="hand" :size="18" /></span>
            <span class="min-w-0 flex-1">
              <span class="task-title">{{ r.title }}{{ r.finding ? `: ${r.finding.title}` : "" }}</span>
              <span class="task-meta">{{ $t("home.queue.asks", { who: r.askedBy }) }}<template v-if="r.engagement"> <span>·</span> {{ r.engagement.code }}</template> <span>·</span> <time :datetime="r.askedAt">{{ timeAgo(r.askedAt) }}</time></span>
            </span>
            <span class="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">{{ $t("home.queue.needsYes") }}</span>
            <Icon name="chevron-right" class="task-arrow" :size="16" />
          </NuxtLink>
        </li>
        <li v-if="counts.requests > requests.length" class="px-5 py-1 text-right"><NuxtLink class="sk-action" to="/requests">{{ $t("home.queue.allRequests") }} <Icon name="arrow-right" :size="14" /></NuxtLink></li>
      </template>
      <template v-if="includes('asks')">
        <li v-for="r in asks" :key="r.id">
          <NuxtLink :to="{ path: '/engagements', query: { status: 'asked', ask: r.id } }" class="task">
            <span class="task-icon bg-accent-soft text-accent"><Icon name="clipboard" :size="18" /></span>
            <span class="min-w-0 flex-1">
              <span class="task-title">{{ r.title }}</span>
              <span class="task-meta">{{ r.customer ? $t("home.queue.wantsTestAt", { who: r.askedBy, customer: r.customer.name }) : $t("home.queue.wantsTest", { who: r.askedBy }) }} <span>·</span> <time :datetime="r.sentAt ?? undefined">{{ timeAgo(r.sentAt) }}</time></span>
            </span>
            <span class="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">{{ askState(r.state, "team", r.news).label }}</span>
            <Icon name="chevron-right" class="task-arrow" :size="16" />
          </NuxtLink>
        </li>
        <li v-if="counts.asks > asks.length" class="px-5 py-1 text-right"><NuxtLink class="sk-action" to="/engagements?status=asked">{{ $t("home.queue.allRequests") }} <Icon name="arrow-right" :size="14" /></NuxtLink></li>
      </template>
      <li v-if="counts.inbox && includes('inbox')">
        <NuxtLink to="/inbox" class="task">
          <span class="task-icon bg-accent-soft text-accent"><Icon name="inbox" :size="18" /></span>
          <span class="min-w-0 flex-1">
            <span class="task-title">{{ $t("home.queue.reports") }}</span>
            <span class="task-meta">{{ $t("app.menu.inbox") }}</span>
          </span>
          <span class="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">{{ $t("home.queue.reportCount", { count: counts.inbox }) }}</span>
          <Icon name="chevron-right" class="task-arrow" :size="16" />
        </NuxtLink>
      </li>
      <template v-if="includes('triage')">
        <li v-for="e in triage" :key="e.id">
          <NuxtLink :to="`/engagements/${e.id}/triage`" class="task">
            <span class="task-icon bg-accent-soft text-accent"><Icon name="inbox" :size="18" /></span>
            <span class="min-w-0 flex-1">
              <span class="task-title">{{ e.title }}</span>
              <span class="task-meta">{{ $t("terms.findingState.triage.label") }} <span>·</span> {{ e.code }}</span>
            </span>
            <span class="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">{{ $t("home.queue.submissions", { count: e.submissions }) }}</span>
            <Icon name="chevron-right" class="task-arrow" :size="16" />
          </NuxtLink>
        </li>
      </template>
      <template v-for="g in visibleGroups" :key="g.key">
        <li v-for="f in queues[g.key]" :key="g.key + f.id">
          <NuxtLink :to="`/findings/${f.id}`" class="task">
            <span class="task-icon" :class="g.tone"><Icon :name="g.icon" :size="18" /></span>
            <span class="min-w-0 flex-1">
              <span class="task-title" :title="f.title">{{ f.title }}</span>
              <span class="task-meta">
                {{ g.label }} <span>·</span> {{ f.fullRef ?? f.ref }}
                <span v-if="f.system" class="hidden xl:inline">· &nbsp;{{ f.system.key }}</span>
                <span v-if="g.key !== 'retests' || f.dueAt" class="hidden sm:inline">·</span>
                <DueDate v-if="g.key === 'retests'" :due-at="f.dueAt" :status="f.status" class="max-sm:!hidden" />
                <time v-else :datetime="f.updatedAt ?? undefined" class="hidden sm:inline">{{ timeAgo(f.updatedAt) }}</time>
              </span>
            </span>
            <SeverityBadge :severity="f.severity" />
            <Icon name="chevron-right" class="task-arrow" :size="16" />
          </NuxtLink>
        </li>
        <li v-if="counts[g.key] > queues[g.key].length || (filter === 'retests' && g.key === 'retests')" class="px-5 py-1 text-right">
          <NuxtLink class="sk-action" :to="g.key === 'retests' ? '/retests' : '/findings?state=' + (g.key === 'review' ? 'in_review' : 'changes_requested')">
            {{ g.key === "retests" ? $t("home.queue.openRetests") : $t("home.queue.allInState") }} <Icon name="arrow-right" :size="14" />
          </NuxtLink>
        </li>
      </template>
    </ul>
    <p v-else class="flex items-center gap-3 border-t border-line px-5 py-6 text-base text-muted">
      <Icon name="circle-check" class="text-success" :size="20" /> {{ $t("home.queue.empty") }}
    </p>
  </section>
</template>

<style scoped>
li + li { border-top: 1px solid var(--sk-line); }
.task {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 13px 20px;
}
.task:hover, .task:focus-visible { background: var(--sk-hover); }
.task-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: var(--sk-radius-xl);
}
.task-title {
  display: block;
  font-size: 0.875rem;
  font-weight: 560;
  letter-spacing: -.018em;
  line-height: 1.3125rem;
  overflow-wrap: anywhere;
}
.task-meta {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 3px;
  color: var(--sk-muted);
  font-size: 0.75rem;
  line-height: 1.125rem;
}
.task-arrow { color: var(--sk-faint); transition: translate 160ms; }
.task:hover .task-arrow { color: var(--sk-accent); translate: 2px 0; }
@media (max-width: 639px) {
  .task { padding: 13px 14px; gap: 9px; }
  .task-icon { width: 30px; height: 30px; border-radius: var(--sk-radius-md); }
  .task-arrow { display: none; }
}
</style>
