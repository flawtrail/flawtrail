<script setup lang="ts">
import { Button, Icon, Tooltip } from "@flawtrail/ui";
import type { FindingContentsData } from "~/components/finding/FindingContents.vue";
import type { AgentChange } from "~/utils/finding-types";

// A triage item in full: what the agent or scanner reported, with the
// evidence it brought, and the three decisions a person makes about it.
export interface TriageDetail extends FindingContentsData {
  id: string;
  title: string;
  createdAt: string | null;
  source: string | null;
  sourceDetail: string;
  createdBy: { id: string; name: string; kind: string } | null;
  system: { id: string; key: string; name: string } | null;
  duplicateOf: { id: string; ref: string | null; title: string } | null;
  access: { canEdit: boolean };
  changedByAgent?: AgentChange | null;
}

defineProps<{ detail: TriageDetail; engagementId: string; busy?: boolean; keys?: boolean; /** Some are ticked: the filled button is the one for those. */ ticked?: boolean; /** Its title stands above it already. */ titled?: boolean }>();
const emit = defineEmits<{ accept: []; dismiss: []; merge: [into?: string]; changes: [] }>();
</script>

<template>
  <article class="flex min-h-full flex-col">
    <div v-if="detail.access.canEdit" class="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-panel/95 px-5 py-2.5 backdrop-blur-sm lg:px-7">
      <Button :variant="ticked ? 'secondary' : 'primary'" icon="check" :disabled="busy" :shortcut="keys ? 'A' : undefined" @click="emit('accept')">Accept</Button>
      <Button variant="secondary" icon="git-merge" :disabled="busy" :shortcut="keys ? 'M' : undefined" @click="emit('merge')">Merge into…</Button>
      <Button variant="ghost" icon="circle-slash" :disabled="busy" :shortcut="keys ? 'D' : undefined" @click="emit('dismiss')">Dismiss</Button>
      <Tooltip v-if="!titled" content="Open as a finding page">
        <LinkButton :to="`/engagements/${engagementId}/findings/${detail.id}`" variant="ghost" icon="external-link" square class="ml-auto" aria-label="Open as a finding page" />
      </Tooltip>
    </div>

    <div class="flex flex-col gap-6 px-5 py-5 lg:px-7">
      <header class="flex flex-col gap-2">
        <h2 v-if="!titled" class="text-lg font-semibold leading-snug tracking-tight text-ink">{{ detail.title }}</h2>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          <SeverityBadge :severity="detail.severity" />
          <CvssBadge v-if="detail.cvss" :cvss="detail.cvss" :rated="detail.severity" />
          <span class="inline-flex items-center gap-1.5 text-muted">
            <Icon :name="detail.source === 'agent' ? 'bot' : 'file-input'" :size="14" />
            <template v-if="detail.source === 'agent'">Submitted by {{ detail.createdBy?.name ?? detail.sourceDetail }}</template>
            <template v-else>Imported by {{ detail.createdBy?.name ?? "someone" }}<span v-if="detail.sourceDetail" class="font-mono text-[0.75rem]">&nbsp;{{ detail.sourceDetail }}</span></template>
            <time :datetime="detail.createdAt ?? undefined" :title="fullDate(detail.createdAt)">{{ timeAgo(detail.createdAt) }}</time>
          </span>
          <span v-if="detail.system" class="inline-flex items-baseline gap-1.5 text-muted">
            <span class="font-mono text-[0.75rem] text-ink-2">{{ detail.system.key }}</span>{{ detail.system.name }}
          </span>
          <NuxtLink v-if="titled" :to="`/engagements/${engagementId}/findings/${detail.id}`" class="inline-flex items-center gap-1.5 py-1 font-medium sk-link"><Icon name="external-link" :size="14" />{{ $t("app.shortcuts.open") }}</NuxtLink>
        </div>
      </header>

      <ChangedNote v-if="detail.changedByAgent" :change="detail.changedByAgent" @view="emit('changes')" />

      <div v-if="detail.duplicateOf" class="flex flex-wrap items-center gap-3 rounded-md border border-attention/40 bg-attention-soft px-3 py-2.5 text-sm">
        <Icon name="copy" :size="15" class="text-warning" />
        <p class="min-w-0 flex-1 text-ink-2">
          Possible duplicate of
          <NuxtLink :to="`/engagements/${engagementId}/findings/${detail.duplicateOf.id}`" class="font-medium text-ink hover:underline"><RefTag :value="detail.duplicateOf.ref" class="mr-1" />{{ detail.duplicateOf.title }}</NuxtLink>
        </p>
        <Button v-if="detail.access.canEdit" size="xs" variant="secondary" icon="git-merge" :disabled="busy" @click="emit('merge', detail.duplicateOf.id)">Merge into {{ detail.duplicateOf.ref ?? "it" }}</Button>
      </div>

      <FindingContents :key="detail.id" :detail="detail" :empty="`The ${detail.source === 'agent' ? 'agent' : 'scanner'} sent no description.`" />
    </div>
  </article>
</template>
