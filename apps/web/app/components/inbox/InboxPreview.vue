<script setup lang="ts">
import { Button, Icon } from "@flawtrail/ui";
import type { FindingContentsData } from "~/components/finding/FindingContents.vue";

// A report in the shared inbox in full, with what may be done about it: put
// it where it belongs, or say why it isn't a finding.
export interface InboxDetail extends FindingContentsData {
  id: string;
  title: string;
  state: "waiting" | "accepted" | "dismissed";
  source: "manual" | "agent" | "plugin";
  reason: string;
  hint: string;
  plugin: string | null;
  createdAt: string;
  decidedAt: string | null;
  reporter: { id: string; name: string; kind: string } | null;
  decidedBy: { id: string; name: string } | null;
  system: { id: string; key: string; name: string } | null;
  finding: { id: string; ref: string | null; title: string; engagementId: string } | null;
  revision: number;
  changedAt: string | null;
  /** As it was first sent, when it was changed since. */
  original: Record<string, unknown> | null;
  suggestion: { system: { id: string; key: string; name: string } | null; engagement: { id: string; code: string; title: string } | null; because: string } | null;
  access: { canSort: boolean; canWithdraw: boolean; canRestore: boolean };
}

defineProps<{ detail: InboxDetail; busy?: boolean; keys?: boolean; /** Some are ticked: the filled button is the one for those. */ ticked?: boolean }>();
/** A plugin's report says where the original is. */
const withLinks = (text: string) => text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => ({ text: part, link: i % 2 === 1 }));
const emit = defineEmits<{ accept: []; dismiss: []; restore: []; changes: [] }>();
</script>

<template>
  <article class="flex min-h-full flex-col">
    <div v-if="detail.state === 'waiting' && (detail.access.canSort || detail.access.canWithdraw)" class="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-panel/95 px-5 py-2.5 backdrop-blur-sm lg:px-7">
      <template v-if="detail.access.canSort">
        <Button :variant="ticked ? 'secondary' : 'primary'" icon="check" :disabled="busy" :shortcut="keys ? 'A' : undefined" @click="emit('accept')">Accept…</Button>
        <Button variant="ghost" icon="circle-slash" :disabled="busy" :shortcut="keys ? 'D' : undefined" @click="emit('dismiss')">Dismiss</Button>
      </template>
      <Button v-else variant="ghost" icon="undo-2" :disabled="busy" @click="emit('dismiss')">Withdraw</Button>
    </div>

    <div class="flex flex-col gap-6 px-5 py-5 lg:px-7">
      <header class="flex flex-col gap-2">
        <h2 class="text-lg font-semibold leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">{{ detail.title }}</h2>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          <SeverityBadge :severity="detail.severity" />
          <CvssBadge v-if="detail.cvss" :cvss="detail.cvss" :rated="detail.severity" />
          <span class="inline-flex items-center gap-1.5 text-muted">
            <Icon :name="REPORTER_ICONS[detail.source]" :size="14" />
            Reported by {{ detail.reporter?.name ?? "a former user" }}
            <time :datetime="detail.createdAt" :title="fullDate(detail.createdAt)">{{ timeAgo(detail.createdAt) }}</time>
          </span>
        </div>
      </header>

      <ChangedNote v-if="detail.original && detail.changedAt" :change="{ by: detail.reporter?.name ?? '', via: '', at: detail.changedAt }" @view="emit('changes')" />

      <div v-if="detail.state !== 'waiting'" class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line bg-sunken px-3 py-2.5 text-sm" role="status">
        <Icon :name="detail.state === 'accepted' ? 'circle-check' : 'circle-slash'" :size="16" :class="detail.state === 'accepted' ? 'text-success' : 'text-muted'" class="shrink-0" />
        <div class="min-w-0 flex-1 text-ink-2">
          <p>
            <template v-if="detail.state === 'accepted'">
              Accepted<template v-if="detail.finding"> as <NuxtLink :to="`/findings/${detail.finding.id}`" class="font-medium text-ink hover:underline"><RefTag :value="detail.finding.ref" class="mr-1" />{{ detail.finding.title }}</NuxtLink></template>
            </template>
            <template v-else>{{ detail.decidedBy?.id === detail.reporter?.id ? "Withdrawn" : "Dismissed" }}</template><template v-if="detail.decidedBy">, by {{ detail.decidedBy.name }}</template>
            <time v-if="detail.decidedAt" :datetime="detail.decidedAt" :title="fullDate(detail.decidedAt)" class="text-muted">&nbsp;{{ timeAgo(detail.decidedAt) }}</time>
            <template v-if="detail.state === 'accepted' && detail.access.canRestore">. The finding was later deleted.</template>
          </p>
          <p v-if="detail.reason" class="mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{{ detail.reason }}</p>
        </div>
        <Button v-if="detail.access.canRestore" size="xs" variant="secondary" icon="rotate-ccw" :disabled="busy" @click="emit('restore')">Move back to inbox</Button>
      </div>

      <section v-if="detail.state === 'waiting' || detail.hint || detail.system" aria-labelledby="inbox-where">
        <h3 id="inbox-where" class="mb-1.5 text-xs font-medium text-muted">{{ detail.source === "plugin" ? "Source" : "Suggested location" }}</h3>
        <div class="flex flex-col gap-1.5 text-sm text-ink-2">
          <p v-if="detail.hint" class="whitespace-pre-line [overflow-wrap:anywhere]"><template v-for="(part, i) in withLinks(detail.hint)" :key="i"><PluginLink v-if="part.link" :href="part.text">{{ part.text }}</PluginLink><template v-else>{{ part.text }}</template></template></p>
          <p v-if="detail.system">{{ detail.reporter?.name ?? "The reporter" }} suggested <span class="font-mono text-[0.75rem] text-ink">{{ detail.system.key }}</span> {{ detail.system.name }}.</p>
          <p v-if="detail.suggestion" class="flex items-start gap-2">
            <Icon name="map-pin" :size="14" class="mt-0.5 shrink-0 text-accent" />
            <span class="[overflow-wrap:anywhere]">
              Probably
              <template v-if="detail.suggestion.system"><strong class="font-medium text-ink">{{ detail.suggestion.system.name }}</strong><template v-if="detail.suggestion.engagement"> in </template></template>
              <strong v-if="detail.suggestion.engagement" class="font-medium text-ink">{{ detail.suggestion.engagement.code }} {{ detail.suggestion.engagement.title }}</strong><template v-if="detail.suggestion.because">, based on <span class="font-mono text-[0.75rem]">{{ detail.suggestion.because }}</span></template>.
              <template v-if="detail.suggestion.system && !detail.suggestion.engagement">No open engagement includes it.</template>
            </span>
          </p>
          <p v-else-if="!detail.hint && !detail.system" class="text-muted">No suggestions.</p>
        </div>
      </section>

      <FindingContents :key="detail.id" :detail="detail" empty="No description." />
    </div>
  </article>
</template>
