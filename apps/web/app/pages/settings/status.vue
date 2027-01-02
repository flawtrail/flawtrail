<script setup lang="ts">
import type { ServiceState, UpdateChannel } from "@flawtrail/core";
import type { Tone } from "@flawtrail/ui";
import { useIntervalFn } from "@vueuse/core";

// Whether everything Flawtrail runs on is up, and how it did on each of the last
// 30 days. Readings are taken once a minute.

useHead({ title: "Status" });

interface Day {
  day: string;
  ok: number;
  total: number;
}
interface Status {
  services: { key: string; label: string; description: string; state: ServiceState; ms: number | null; error: string | null; checkedAt: string | null; history: Day[] }[];
  jobs: { queued: number; running: number; failedToday: number; waitingSince: string | null };
  lastBackup: string | null;
  /** The command for it, while there are files to move. */
  moveFiles: string | null;
}
// Without canFail: what it knew before a failure says nothing about now.
const { data, error, refresh } = await useFetch<Status>("/api/status");
/** Nothing here changes from one minute to the next, so it is asked for once. */
const { data: storage, error: noStorage, refresh: askStorage } = await useFetch("/api/storage");
const { resume } = useIntervalFn(() => void (document.visibilityState === "visible" && refresh()), 30_000, { immediate: false });
onMounted(resume);

// ── The version ──
const { public: config } = useRuntimeConfig();
const { data: update, refresh: refreshUpdate } = useUpdate();
const versionText = computed(() => {
  const u = update.value;
  if (!u?.possible || !u.enabled || !u.checkedAt) return "";
  if (u.newer) return `Version ${u.newer.version} is out${u.newer.published ? `, since ${formatDate(u.newer.published, { day: "numeric", month: "long", year: "numeric" })}` : ""}.${u.newer.security ? " It fixes security vulnerabilities." : ""}${u.newer.trial ? " It isn't finished yet. Make a backup before you try it." : ""}`;
  return u.error ? `${u.error} Flawtrail tries again later.` : `You have the latest version. Checked ${timeAgo(u.checkedAt)}.`;
});
const saveUpdates = (body: { updateCheck?: boolean; updateChannel?: UpdateChannel }) => void api("/api/settings", { method: "PATCH", body }).catch(() => {}).finally(() => refreshUpdate());
const lookForUpdates = computed({ get: () => update.value?.enabled ?? false, set: (updateCheck) => saveUpdates({ updateCheck }) });
const channel = computed({ get: () => update.value?.channel ?? "stable", set: (updateChannel) => saveUpdates({ updateChannel }) });
const CHANNELS: { value: UpdateChannel; label: string; says: string }[] = [
  { value: "stable", label: "Stable", says: "Versions for everyday use." },
  { value: "beta", label: "Stable and beta", says: "Betas are nearly finished, but can still have bugs." },
  { value: "alpha", label: "Stable, beta and alpha", says: "Alphas are early previews. They can break, so don't use them for real findings." },
];
const channelSays = computed(() => {
  const says = CHANNELS.find((c) => c.value === channel.value)!.says;
  return channel.value === "stable" && update.value?.version.includes("-") ? `${says} You run a pre-release, so you are also told about the next one.` : says;
});

const STATE: Record<ServiceState, { label: string; tone: Tone }> = {
  up: { label: "Up", tone: "success" },
  down: { label: "Down", tone: "danger" },
  silent: { label: "Not reporting", tone: "danger" },
  off: { label: "Not set up", tone: "muted" },
};
const trouble = computed(() => (data.value?.services ?? []).filter((s) => s.state === "down" || s.state === "silent"));

function uptime(history: Day[]): string {
  const total = history.reduce((n, d) => n + d.total, 0);
  if (!total) return "No readings yet";
  const share = (history.reduce((n, d) => n + d.ok, 0) / total) * 100;
  // Never round a failure away.
  return `${share === 100 ? "100" : Math.min(share, 99.99).toFixed(2)} % of checks passed`;
}
const barClass = (d: Day) => (!d.total ? "bg-line" : d.ok === d.total ? "bg-success" : d.ok / d.total > 0.95 ? "bg-warning" : "bg-danger");
const dayText = (d: Day) => `${formatDate(d.day, { day: "numeric", month: "short" })}: ${!d.total ? "no readings" : d.ok === d.total ? "no failures" : `${d.total - d.ok} of ${d.total} checks failed`}`;
</script>

<template>
  <AppPage title="Status" :description="error ? undefined : trouble.length ? `Needs attention: ${trouble.map((s) => s.label).join(', ')}.` : 'Everything is running.'">
    <LoadFailed v-if="error" title="Couldn't load the status" :again="refresh" />
    <LoadFailed v-if="noStorage" :title="$t('settings.storage.failed')" :again="askStorage" class="mb-5" />
    <StorageUse v-else-if="storage" :use="storage" />

    <ul v-if="data" class="sk-card mb-5 divide-y divide-line">
      <li v-for="s in data.services" :key="s.key" class="px-5 py-4">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-ink">{{ s.label }}</h2>
            <p class="text-xs text-muted">{{ s.state === "down" ? s.error : s.state === "silent" && s.checkedAt ? `Last heard from ${timeAgo(s.checkedAt)}.` : s.description }}<template v-if="s.key === 'backup'">{{ data.lastBackup ? ` The last good one was made ${timeAgo(data.lastBackup)}. ` : " " }}<NuxtLink to="/settings/backups" class="font-medium text-accent underline">{{ s.state === "off" ? "Set it up" : "See them" }}</NuxtLink></template></p>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <span v-if="s.state === 'up' && s.ms && s.key !== 'backup'" class="text-xs tabular-nums text-muted">{{ s.ms }} ms</span>
            <Badge :tone="STATE[s.state].tone">{{ STATE[s.state].label }}</Badge>
          </div>
        </div>
        <template v-if="s.state !== 'off'">
          <div class="mt-3 flex h-6 gap-[2px]" role="img" :aria-label="`Last 30 days: ${uptime(s.history)}`">
            <Tooltip v-for="d in s.history" :key="d.day" :content="dayText(d)" placement="top">
              <span :class="['h-full min-w-0 flex-1 rounded-[2px]', barClass(d)]" />
            </Tooltip>
          </div>
          <p class="mt-1.5 flex justify-between text-2xs text-muted">
            <span>30 days ago</span><span>{{ uptime(s.history) }}</span><span>Today</span>
          </p>
        </template>
        <Notice v-if="s.key === 'storage' && data?.moveFiles" class="mt-3">
          Some files are still in the uploads folder instead of the bucket. They still work. To move them, run this on the server:
          <code class="font-mono text-xs text-ink">{{ data.moveFiles }}</code>
        </Notice>
      </li>
    </ul>

    <SettingsSection v-if="data" title="Background jobs" description="PDFs, webhooks, emails and backups that are waiting for the worker or running.">
      <dl class="grid grid-cols-3 gap-4 text-sm">
        <div><dt class="text-xs text-muted">Waiting</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ data.jobs.queued }}</dd></div>
        <div><dt class="text-xs text-muted">Running</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ data.jobs.running }}</dd></div>
        <div><dt class="text-xs text-muted">Failed in 24 hours</dt><dd class="text-lg font-semibold tabular-nums text-ink">{{ data.jobs.failedToday }}</dd></div>
      </dl>
      <p v-if="data.jobs.waitingSince" class="text-xs text-muted">The oldest job was queued {{ timeAgo(data.jobs.waitingSince) }}.</p>
    </SettingsSection>

    <SettingsSection title="Version">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-ink-2"><span class="font-semibold text-ink">{{ config.appName }} {{ config.version }}</span><template v-if="versionText"><br>{{ versionText }}</template></p>
        <Button v-if="update?.newer" as="a" :href="update.newer.url" target="_blank" rel="noopener noreferrer" variant="secondary" size="sm" icon="circle-arrow-up">See what's new</Button>
      </div>
      <Switch v-if="update?.possible" v-model="lookForUpdates" label="Notify administrators about new versions" help="They see it in Settings, and on their home page and by email when it fixes a security vulnerability. Asks GitHub at most twice a day. Nothing about this installation is sent." />
      <fieldset v-if="update?.possible && update.enabled" class="flex flex-col items-start gap-1.5">
        <legend class="sk-label mb-1.5">Release channel</legend>
        <Segmented v-model="channel" aria-label="Release channel" :options="CHANNELS" />
        <p class="sk-help">{{ channelSays }}</p>
      </fieldset>
    </SettingsSection>
  </AppPage>
</template>
