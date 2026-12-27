<script setup lang="ts">
import type { BackupPlan, BackupStatus } from "@flawtrail/core";
import { Button, CodeSample, Icon, Notice, StatusMark, toast, type Tone } from "@flawtrail/ui";
import { useIntervalFn } from "@vueuse/core";

// Backups: whether they work, a button to make one now, and what somebody has to
// know before they need one. Where they go is set on the server, and restoring
// happens there too: one wrong click here must not be able to replace everything.

useHead({ title: "Backups" });

interface Backups {
  plan: BackupPlan | null;
  workerRuns: boolean;
  emailOn: boolean;
  lastGood: string | null;
  busy: boolean;
  latest: { id: string; status: BackupStatus; path: string; bytes: number; files: number; newFiles: number; missing: number; error: string | null; startedBy: string | null; at: string }[];
  commands: { check: string; restore: string };
}
const { data, refresh } = await useFetch<Backups>("/api/settings/backups");
let ticks = 0;
const { resume } = useIntervalFn(() => void (document.visibilityState === "visible" && (data.value?.busy || ++ticks % 10 === 0) && refresh()), 3000, { immediate: false });
onMounted(resume);

const plan = computed(() => data.value?.plan ?? null);
const isSet = computed(() => !!plan.value && (!!plan.value.place || !!plan.value.problem));
const kept = computed(() => {
  const { place, days = 0, weeks = 0 } = plan.value ?? {};
  if (place?.kind === "bucket") return "Your bucket's own rules remove old ones. The first of each week is in the folder “weekly”, the others are in “daily”.";
  return `The ones of the last ${plural(days, "day")} are kept, and the first of each of the last ${plural(weeks, "week")}.`;
});

const asking = ref(false);
async function backUpNow() {
  asking.value = true;
  try {
    await api("/api/settings/backups", { method: "POST" });
    toast.success("The backup has started");
  } catch {
    // The toast says why.
  } finally {
    await refresh();
    asking.value = false;
  }
}

const RESULT: Record<BackupStatus, { label: string; tone: Tone }> = {
  queued: { label: "Waiting", tone: "info" },
  running: { label: "Being made", tone: "info" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
function about(b: Backups["latest"][number]): string {
  if (b.status === "failed") return b.error ?? "";
  if (b.status !== "done") return b.error ? `Trying again. ${b.error}` : "";
  const files = b.newFiles ? `, and ${plural(b.newFiles, "new uploaded file")}` : "";
  return `${b.path} · ${size(b.bytes)}${files}.${b.missing ? ` ${plural(b.missing, "upload")} couldn't be read, so ${b.missing === 1 ? "it isn't" : "they aren't"} in it.` : ""}${b.error ? ` ${b.error}` : ""}`;
}

const FOLDER = "BACKUP_DIR=/mnt/backups/pentest";
const BUCKET = "BACKUP_S3_ENDPOINT=https://s3.eu-north-1.amazonaws.com\nBACKUP_S3_REGION=eu-north-1\nBACKUP_S3_BUCKET=your-backups\nBACKUP_S3_ACCESS_KEY_ID=\nBACKUP_S3_SECRET_ACCESS_KEY=";
</script>

<template>
  <AppPage kind="form" title="Backups" description="Every night, an encrypted copy of everything somewhere else: findings, reports, people, settings and uploaded files.">
    <template #actions>
      <Button v-if="plan?.place" variant="primary" :loading="asking || data?.busy" :disabled="!data?.workerRuns" @click="backUpNow">Back up now</Button>
    </template>

    <template v-if="data">
      <Notice v-if="!data.workerRuns" tone="danger" class="mb-5" role="status">
        The worker makes the backups, and it isn't running. Nothing is backed up until it does.
      </Notice>

      <SettingsSection v-if="plan && isSet" title="Status" description="How the backups are doing.">
        <Notice v-if="plan.problem" tone="danger" role="status">
          {{ plan.problem }}
        </Notice>
        <dl v-else class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-xs text-muted">Last good backup</dt>
            <dd class="font-medium text-ink">{{ data.lastGood ? timeAgo(data.lastGood) : "None yet" }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">Every night at</dt>
            <dd class="font-medium text-ink">{{ plan.time }} <span class="font-normal text-muted">({{ plan.zone }})</span></dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-xs text-muted">{{ plan.place?.kind === "bucket" ? "In the bucket" : "In the folder" }}</dt>
            <dd class="text-ink [overflow-wrap:anywhere]">{{ plan.place?.label }}</dd>
          </div>
        </dl>
        <template v-if="plan.place">
          <p class="text-xs leading-relaxed text-muted">{{ kept }}</p>
          <p v-if="plan.uploadsElsewhere" class="flex gap-2 rounded-md bg-info-soft px-3 py-2 text-sm text-ink-2">
            <Icon name="info" :size="15" class="mt-0.5 shrink-0 text-info" />Uploaded files are in a bucket of their own and aren't copied. Back that bucket up with the tools of your storage.
          </p>
          <Notice v-if="plan.sameBucket">
            Backups go to the same bucket as the uploads. Whatever happens to one happens to both. Use another bucket, with a key that can't delete.
          </Notice>
          <Notice v-if="!data.emailOn">
            Email isn't turned on, so nobody is told when a backup fails. <NuxtLink to="/settings/email" class="font-medium text-accent underline">Set it up</NuxtLink>
          </Notice>
        </template>
      </SettingsSection>

      <SettingsSection v-else-if="plan" title="Set up backups" description="Where they go is chosen on the server, so nobody can turn them off from here.">
        <p class="text-sm text-ink-2">Add one of these to <code class="font-mono text-xs text-ink">.env</code> and start the app again. The first backup is made right away.</p>
        <div>
          <h3 class="text-sm font-medium text-ink">A folder</h3>
          <p class="mb-2 text-xs text-muted">On another disk or another machine: a backup beside the original is lost with it.</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ FOLDER }}</CodeSample>
        </div>
        <div>
          <h3 class="text-sm font-medium text-ink">An S3 bucket</h3>
          <p class="mb-2 text-xs text-muted">Instead of a folder. Never the bucket for uploads, if there is one, and with a key that can add files but not delete them. Then somebody who breaks into this server can't wipe the backups.</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ BUCKET }}</CodeSample>
        </div>
        <p class="text-xs text-muted">The rights that key needs, and all other settings: docs/OPERATIONS.md, “Back up”.</p>
      </SettingsSection>

      <SettingsSection title="The key" description="The one thing that is never in a backup.">
        <Notice icon="key-round">
          Without <code class="font-mono text-xs text-ink">SECRETS_KEY</code> a backup is useless. Every backup is encrypted with it, and nobody can open one without exactly that value. It is in <code class="font-mono text-xs text-ink">.env</code> on the server. Keep a copy in a password manager or a safe, and check now that it is there.
        </Notice>
      </SettingsSection>

      <SettingsSection v-if="data.latest.length" title="Latest backups" description="How they went. Each one is read back before it counts as done.">
        <ul class="divide-y divide-line">
          <li v-for="b in data.latest" :key="b.id" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
            <span class="min-w-0 truncate text-sm text-ink" :title="fullDate(b.at)">{{ formatDate(b.at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }}</span>
            <StatusMark v-if="b.status === 'done' && (b.missing || b.error)" tone="warning" label="Done, with a problem" />
            <StatusMark v-else :tone="RESULT[b.status].tone" :label="RESULT[b.status].label" />
            <span v-if="about(b) || b.startedBy" class="w-full text-xs text-muted [overflow-wrap:anywhere]">{{ about(b) }}{{ b.startedBy ? ` Started by ${b.startedBy}.` : "" }}</span>
          </li>
        </ul>
      </SettingsSection>

      <SettingsSection v-if="isSet" title="Restore" description="Only on the server itself. One wrong click here could replace everything.">
        <div>
          <p class="mb-2 text-sm text-ink-2">See whether the latest backup can be read. This changes nothing, so try it now:</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ data.commands.check }} latest</CodeSample>
        </div>
        <div>
          <p class="mb-2 text-sm text-ink-2">List the backups and put one back. It is checked first, and what is there now is saved before it is replaced:</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ data.commands.restore }}</CodeSample>
        </div>
      </SettingsSection>
    </template>
  </AppPage>
</template>
