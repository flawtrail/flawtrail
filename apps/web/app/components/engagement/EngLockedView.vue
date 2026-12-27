<script setup lang="ts">
import { lockedWords, type LockedContents } from "@flawtrail/core";
import { Button, Icon, Notice, Spinner } from "@flawtrail/ui";

// What there is of an engagement while it is locked away. In place of all its tabs, so an
// old link to any of them ends here and not at something broken.
const props = defineProps<{ engagement: EngagementDetail }>();
defineEmits<{ unlock: [] }>();
const e = computed(() => props.engagement);
const lock = computed(() => e.value.lock);
const full = computed(() => e.value.access.view === "full");
const opening = computed(() => lock.value.state === "unlocking");
const inside = computed(() => (lock.value.contents ? lockedWords(lock.value.contents as LockedContents) : []));
const long = (iso: string) => formatDate(iso, { day: "numeric", month: "long", year: "numeric" });
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
</script>

<template>
  <PageBody width="lg">
    <section class="sk-card p-5 sm:p-7" aria-labelledby="h-locked">
      <div class="flex items-start gap-4 max-sm:flex-col">
        <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-sunken text-ink-2"><Icon name="lock-keyhole" :size="19" /></span>
        <div class="min-w-0 flex-1">
          <h2 id="h-locked" class="text-md font-semibold text-ink">{{ opening ? "Being unlocked" : "Locked away" }}</h2>
          <p v-if="opening" class="mt-1 flex items-start gap-2 text-sm text-ink-2" role="status"><Spinner class="mt-0.5 shrink-0" />Everything is being put back and compared. This can take some minutes, and the page opens when it is done.</p>
          <template v-else>
            <p class="mt-1 max-w-2xl text-sm leading-relaxed text-ink-2">
              <template v-if="lock.at">Since {{ long(lock.at) }}<template v-if="lock.by">, by {{ lock.by.name }}</template>. </template>
              The findings, evidence and report are encrypted, and nobody can read them without the passphrase. That goes for whoever runs this server too.
            </p>
            <blockquote v-if="lock.reason" class="mt-3 max-w-2xl border-l-2 border-line-strong pl-3 text-sm whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{{ lock.reason }}</blockquote>
            <Notice v-if="lock.error" tone="danger" class="mt-4">It couldn't be unlocked: {{ lock.error }} Nothing was lost.</Notice>
            <Button v-if="lock.canUnlock" variant="primary" icon="lock-open" class="mt-4" @click="$emit('unlock')">Unlock</Button>
            <p v-else class="mt-3 text-sm text-muted">{{ full ? "Its lead or a security lead can unlock it, if they have the passphrase." : "Ask whoever tested it for you if you need something from it." }}</p>
          </template>
        </div>
      </div>
      <dl v-if="inside.length" class="mt-6 border-t border-line pt-4 text-sm">
        <dt class="text-xs text-muted">In the encrypted file<template v-if="lock.bytes">, {{ size(lock.bytes) }}</template></dt>
        <dd class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-ink-2"><span v-for="w in inside" :key="w">{{ w }}</span></dd>
      </dl>
    </section>

    <h2 class="mt-8 mb-3 text-sm font-semibold text-ink">What can still be read</h2>
    <dl class="sk-card grid gap-x-8 gap-y-5 p-5 text-sm sm:grid-cols-2 sm:p-6">
      <div>
        <dt class="mb-1.5 text-xs text-muted">Findings</dt>
        <dd v-if="e.findings.total" class="max-w-72"><SeverityBar :counts="e.findings.severity" show-info /></dd>
        <dd v-else class="text-ink-2">None</dd>
      </div>
      <div>
        <dt class="mb-1.5 text-xs text-muted">Report delivered</dt>
        <dd class="text-ink-2">{{ e.deliveredAt ? long(e.deliveredAt) : "Never" }}</dd>
      </div>
      <div>
        <dt class="mb-1.5 text-xs text-muted">Systems</dt>
        <dd v-if="e.systems.length" class="flex flex-wrap gap-x-4 gap-y-1"><NuxtLink v-for="s in e.systems" :key="s.id" :to="`/systems/${s.id}`" class="text-ink-2 hover:text-ink hover:underline">{{ s.name }}</NuxtLink></dd>
        <dd v-else class="text-ink-2">None</dd>
      </div>
      <div>
        <dt class="mb-1.5 text-xs text-muted">Team</dt>
        <dd class="flex flex-wrap gap-x-4 gap-y-1 text-ink-2"><PersonName v-for="m in e.team" :key="m.id" :person="m" /></dd>
      </div>
    </dl>
    <p class="mt-3 text-xs text-muted">Findings that were still open when it was locked away don't count as open anywhere, and nobody is reminded of them.</p>
  </PageBody>
</template>
