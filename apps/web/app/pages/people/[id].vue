<script setup lang="ts">
import { AWAY_KINDS, MEMBER_ROLE_META, OWNER_ROLE_META, awayTitle, type MemberRole, type OwnerRole } from "@flawtrail/core";
import { Button, Icon } from "@flawtrail/ui";

// One person or agent: how to reach them and what they work on, as far as you
// see it yourself. The card behind a name (PersonCard.vue) leads here.

const id = String(useRoute().params.id);
const { user: me } = useMe();
const [{ data, error }, { data: work, refresh: refreshWork }] = await Promise.all([useFetch(`/api/people/${id}`), useFetch(`/api/people/${id}/work`)]);
if (error.value || !data.value || !work.value) throw createError({ statusCode: error.value?.statusCode ?? 404, statusMessage: "That person doesn't exist, or you don't work together on anything.", fatal: true });
const p = computed(() => data.value!);
const w = computed(() => work.value!);
useHead(() => ({ title: p.value.name }));

const mine = computed(() => me.value?.id === id);
const { offered: offersAway, changes: awayChanges, show: showAway } = useTimeAway();
const addsAway = computed(() => mine.value && offersAway.value);
watch(awayChanges, () => refreshWork());
const agent = computed(() => p.value.kind === "agent");
const about = computed(() => [agent.value ? "Agent" : p.value.title, p.value.worksAt].filter(Boolean).join(", "));
const lists = computed(() => [
  { key: "now", title: "Engagements", items: w.value.engagements.now },
  { key: "before", title: "Earlier", items: w.value.engagements.before },
].filter((l) => l.items.length));
type Item = (typeof w.value.engagements.now)[number];
const when = (e: Item) => {
  const f = (d: string, year = false) => formatDate(d, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
  if (e.deliveredAt) return `Delivered ${f(e.deliveredAt, true)}`;
  return e.startDate && e.endDate ? `${f(e.startDate)} – ${f(e.endDate, true)}` : e.startDate ? `From ${f(e.startDate, true)}` : "Not scheduled";
};
const open = (s: { risk: { open: Record<string, number> } }) => Object.values(s.risk.open).reduce((a, b) => a + b, 0);
const nothing = computed(() => !lists.value.length && !w.value.fixes.items.length && !w.value.systems.length);
</script>

<template>
  <PageBody width="xl">
    <header class="flex flex-wrap items-start gap-x-5 gap-y-4 pb-8">
      <PersonAvatar :person="p" :size="56" />
      <div class="min-w-0 flex-1 basis-60">
        <h1 class="text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{{ p.name }}</h1>
        <p v-if="about" class="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{{ about }}</p>
        <p v-if="p.about" class="mt-2 max-w-3xl text-sm whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ p.about }}</p>
        <p v-if="!p.active" class="mt-2 text-sm text-muted">No longer has an account.</p>
      </div>
      <LinkButton v-if="mine" to="/settings/account" size="sm" variant="secondary" icon="pencil-line">Edit your profile</LinkButton>
    </header>

    <div class="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <!-- First on a phone: most who come here want to reach them. -->
      <aside class="flex min-w-0 flex-col gap-8 lg:order-2">
        <section v-if="p.reach || p.answersFor" aria-labelledby="h-reach">
          <h2 id="h-reach" class="mb-2 text-sm font-semibold text-ink">{{ p.answersFor ? "Answers for it" : "Contact" }}</h2>
          <PersonName v-if="p.answersFor" :person="p.answersFor" class="mb-1 text-sm" />
          <PersonReach v-if="p.reach ?? p.answersFor?.reach" :reach="(p.reach ?? p.answersFor?.reach)!" class="-mx-2" />
        </section>

        <section v-if="w.away.length || addsAway" aria-labelledby="h-away">
          <h2 id="h-away" class="mb-2 text-sm font-semibold text-ink">Away</h2>
          <ul v-if="w.away.length" class="flex flex-col gap-1.5 text-sm">
            <li v-for="a in w.away" :key="a.kind + a.start" class="flex items-baseline justify-between gap-3">
              <span class="flex min-w-0 items-baseline gap-2 text-ink-2"><Icon :name="AWAY_KINDS[a.kind].icon" :size="14" class="shrink-0 translate-y-0.5 text-muted" /><span class="[overflow-wrap:anywhere]">{{ awayTitle(a) }}</span></span>
              <span :class="['shrink-0 text-xs', daysFrom(a.start) <= 0 ? 'font-medium text-warning' : 'text-muted']">{{ a.start === a.end ? formatDate(a.start) : `${formatDate(a.start)} – ${formatDate(a.end)}` }}</span>
            </li>
          </ul>
          <template v-if="addsAway">
            <p v-if="!w.away.length" class="text-sm text-muted">Tell the others about a holiday, a conference or training, so that nobody books you.</p>
            <Button size="sm" variant="secondary" icon="calendar-off" class="mt-3" @click="showAway()">{{ w.away.length ? "Change" : "Add time away" }}</Button>
          </template>
        </section>

        <section v-if="w.systems.length" aria-labelledby="h-systems">
          <h2 id="h-systems" class="mb-2 text-sm font-semibold text-ink">Looks after</h2>
          <ul class="flex flex-col gap-3">
            <li v-for="s in w.systems" :key="s.id">
              <NuxtLink :to="`/systems/${s.id}`" class="group block">
                <span class="flex items-baseline justify-between gap-3">
                  <span class="min-w-0 text-sm font-medium text-ink group-hover:underline [overflow-wrap:anywhere]">{{ s.name }}</span>
                  <span class="shrink-0 text-xs text-muted" :title="OWNER_ROLE_META[s.role as OwnerRole]?.description">{{ s.role === "owner" ? "Owner" : "Technical" }}</span>
                </span>
                <span class="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
                  <span class="font-mono">{{ s.key }}</span>
                  <span>{{ open(s) ? plural(open(s), "open finding") : "Nothing open" }}</span>
                  <span v-if="s.risk.overdue" class="font-medium text-danger">{{ s.risk.overdue }} overdue</span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </section>

        <section v-if="p.groups.length" aria-labelledby="h-groups">
          <h2 id="h-groups" class="mb-2 text-sm font-semibold text-ink">Groups</h2>
          <ul class="flex flex-col gap-2 text-sm"><li v-for="g in p.groups" :key="g.id"><PersonCard :person="{ ...g, kind: 'group' }" /></li></ul>
        </section>

        <section v-if="w.agents.length" aria-labelledby="h-agents">
          <h2 id="h-agents" class="mb-2 text-sm font-semibold text-ink">Agents they answer for</h2>
          <ul class="flex flex-col gap-2 text-sm"><li v-for="a in w.agents" :key="a.id"><PersonCard :person="a" /></li></ul>
        </section>
      </aside>

      <div class="flex min-w-0 flex-col gap-10">
        <section v-if="w.fixes.items.length" aria-labelledby="h-fixes">
          <h2 id="h-fixes" class="mb-2 text-sm font-semibold text-ink">Open findings</h2>
          <div class="sk-card overflow-hidden [&>ul]:border-t-0"><HomeFindingList :items="w.fixes.items" meta="due" /></div>
          <p v-if="w.fixes.total > w.fixes.items.length" class="mt-2 text-xs text-muted">and {{ w.fixes.total - w.fixes.items.length }} more with a later deadline</p>
        </section>

        <section v-for="l in lists" :key="l.key" :aria-labelledby="`h-${l.key}`">
          <h2 :id="`h-${l.key}`" class="mb-2 text-sm font-semibold text-ink">{{ l.title }}</h2>
          <ul class="sk-card divide-y divide-line overflow-hidden">
            <li v-for="e in l.items" :key="e.id">
              <NuxtLink :to="`/engagements/${e.id}`" class="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 hover:bg-hover">
                <span class="min-w-0">
                  <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ e.title }}</span>
                  <span class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <RefTag :value="e.code" muted />
                    <EngagementStatusBadge :status="e.status" size="xs" />
                    <span>{{ when(e) }}</span>
                  </span>
                </span>
                <span class="text-xs text-muted">{{ MEMBER_ROLE_META[e.role as MemberRole]?.label ?? e.role }}</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-if="l.key === 'before' && w.engagements.more" class="mt-2 text-xs text-muted">and {{ w.engagements.more }} older</p>
        </section>

        <p v-if="nothing" class="sk-card p-5 text-sm text-muted">{{ mine ? "You aren't on an engagement, and no fix is yours." : `${p.name} works on nothing that you can open.` }}</p>
        <p v-else-if="!mine" class="text-xs text-muted">Only what you can open yourself is listed.</p>
      </div>
    </div>
  </PageBody>
</template>
