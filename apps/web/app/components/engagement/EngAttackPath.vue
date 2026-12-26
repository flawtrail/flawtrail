<script setup lang="ts">
import { Button, Icon, Menu, type MenuEntry } from "@flawtrail/ui";

// One attack path as the team reads it: the steps in order, each with the
// finding that made it possible, down to what they led to. The report draws
// the same thing (AttackPath.vue in the renderer).
defineProps<{ path: AttackPathData; engagementId: string; menu: MenuEntry[]; canEdit?: boolean; busy?: boolean }>();
const emit = defineEmits<{ include: [] }>();
</script>

<template>
  <article :id="`path-${path.id}`" class="scroll-mt-4" :aria-labelledby="`path-${path.id}-title`">
    <header class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <h3 :id="`path-${path.id}-title`" class="text-md font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{{ path.title }}</h3>
        <p class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
          <SeverityBadge :severity="path.severity" />
          <span>{{ plural(path.steps.length, "step") }}</span>
          <span v-if="path.source" class="inline-flex items-center gap-1"><Icon name="file-input" :size="13" />Proposed by {{ path.source }}</span>
          <span v-if="!path.inReport" class="inline-flex items-center gap-1"><Icon name="eye-off" :size="13" />Not in the report</span>
        </p>
      </div>
      <Button v-if="canEdit && !path.inReport" variant="secondary" size="sm" icon="file-check-2" :loading="busy" @click="emit('include')">Put in the report</Button>
      <Menu v-if="menu.length" :items="menu" placement="bottom-end">
        <Button variant="ghost" size="sm" icon="ellipsis" square :aria-label="`Actions for ${path.title}`" />
      </Menu>
    </header>

    <ol class="mt-4">
      <li v-for="(s, i) in path.steps" :key="s.id" class="relative flex gap-3 pb-5 before:absolute before:bottom-0 before:left-3 before:top-6 before:w-px before:bg-line-strong">
        <span class="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-2xs font-semibold tabular-nums text-ink-2" aria-hidden="true">{{ i + 1 }}</span>
        <div class="min-w-0 flex-1 pt-0.5">
          <p class="text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ s.title || s.finding?.title }}</p>
          <NuxtLink v-if="s.finding" :to="`/engagements/${engagementId}/findings/${s.finding.id}`" class="-ml-1 mt-1 inline-flex max-w-full items-center gap-2 rounded-md px-1 py-0.5 text-sm text-muted hover:bg-hover hover:text-ink">
            <SeverityBadge :severity="s.finding.severity" variant="square" />
            <RefTag v-if="s.finding.ref" :value="s.finding.ref" />
            <span :class="!s.finding.ref || (s.title && s.title !== s.finding.title) ? 'truncate' : 'sr-only'">{{ s.finding.title }}</span>
            <FindingStateBadge v-if="s.finding.state !== 'ready'" :state="s.finding.state" size="xs" class="shrink-0" />
          </NuxtLink>
          <p v-if="s.text" class="mt-1 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{{ s.text }}</p>
        </div>
      </li>
    </ol>
    <div class="flex gap-3">
      <span class="grid size-6 shrink-0 place-items-center" aria-hidden="true"><span class="size-3 rounded-full ring-3 ring-bg" :class="SEV_BG[path.severity]" /></span>
      <p class="min-w-0 pt-0.5 text-sm font-semibold text-ink [overflow-wrap:anywhere]"><span class="sr-only">Led to: </span>{{ path.outcome || "What it led to isn't written yet" }}</p>
    </div>
  </article>
</template>
