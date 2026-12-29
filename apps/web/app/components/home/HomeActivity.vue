<script setup lang="ts">
import { Avatar, Icon } from "@flawtrail/ui";

// What happened lately where this person works. Agents carry their own mark,
// so nobody mistakes a scanner's submission for a colleague's.

defineProps<{ items: WidgetOf<"activity"> }>();
const { can } = useMe();
const id = useId();
</script>

<template>
  <section class="sk-card p-5" :aria-labelledby="id">
    <div class="mb-2 flex items-center justify-between">
      <h2 :id="id" class="sk-card-title">{{ $t("home.widgets.activity.label") }}</h2>
      <NuxtLink v-if="can('audit.view')" to="/activity" class="sk-action">{{ $t("app.menu.auditLog") }} <Icon name="arrow-right" :size="14" /></NuxtLink>
    </div>
    <ol v-if="items.length" class="flex flex-col">
      <li v-for="e in items" :key="e.id" class="relative grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 py-3 before:absolute before:top-11 before:-bottom-2 before:left-[15px] before:w-px before:bg-line last:before:hidden">
        <span class="pt-px">
          <span v-if="e.actor?.kind === 'agent'" class="grid size-[30px] place-items-center rounded-full bg-accent-soft text-accent" :title="$t('home.activity.agent')"><Icon name="bot" :size="15" /></span>
          <span v-else-if="e.actor?.kind === 'plugin'" class="grid size-[30px] place-items-center rounded-full bg-sunken text-muted" :title="$t('home.activity.plugin')"><Icon name="blocks" :size="15" /></span>
          <Avatar v-else-if="e.actor" :name="e.actor.name" :size="30" />
          <span v-else class="grid size-[30px] place-items-center rounded-full bg-sunken text-faint" :title="$t('home.activity.automatic')"><Icon :name="e.icon" :size="15" /></span>
        </span>
        <div class="min-w-0 text-sm leading-relaxed">
          <p class="text-ink-2">
            <span class="font-semibold text-ink">{{ e.actor?.name ?? $t("home.activity.automatic") }}</span>
            <span v-if="e.actor?.kind === 'agent'" class="ml-1 rounded-xs bg-accent-soft px-1 py-px text-2xs font-medium text-accent">{{ $t("home.activity.agent") }}</span>
            {{ " " }}
            <TextParts :text="e.action === 'deleted_finding' ? 'activity.feed.deletedFindingIn' : e.gone && e.action === 'created_finding' ? 'activity.feed.createdFinding' : `activity.did.${e.action}`">
              <template #what>
                <NuxtLink v-if="e.finding" :to="`/findings/${e.finding.id}`" class="font-medium text-ink hover:underline">{{ e.finding.title }}</NuxtLink>
                <template v-else-if="e.gone">{{ $t("activity.feed.goneFinding") }}</template>
                <NuxtLink v-else-if="e.engagement" :to="`/engagements/${e.engagement.id}`" class="whitespace-nowrap font-mono text-[0.75rem] font-medium text-ink hover:underline">{{ e.engagement.code }}</NuxtLink>
                <NuxtLink v-else-if="e.system" :to="`/systems/${e.system.id}`" class="font-medium text-ink hover:underline">{{ e.system.name }}</NuxtLink>
              </template>
            </TextParts>
          </p>
          <p class="mt-1 flex items-center gap-2 text-xs text-muted">
            <NuxtLink v-if="e.engagement && (e.finding || e.gone)" :to="`/engagements/${e.engagement.id}`" class="whitespace-nowrap font-mono text-[0.71875rem] hover:text-ink">{{ e.engagement.code }}{{ e.finding?.ref ? `-${e.finding.ref.replace('-', '')}` : "" }}</NuxtLink>
            <time :datetime="e.createdAt" :title="fullDate(e.createdAt)">{{ timeAgo(e.createdAt) }}</time>
          </p>
        </div>
      </li>
    </ol>
    <p v-else class="py-3 text-sm text-muted">{{ $t("home.activity.empty") }}</p>
  </section>
</template>
