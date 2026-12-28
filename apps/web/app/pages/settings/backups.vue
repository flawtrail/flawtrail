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
  if (place?.kind === "bucket") return "Old backups are removed by your bucket's lifecycle rules. The first backup of each week is in the folder “weekly”, the others are in “daily”.";
  return `Keeps daily backups for ${plural(days, "day")} and weekly backups for ${plural(weeks, "week")}.`;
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
  running: { label: "Running", tone: "info" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
function about(b: Backups["latest"][number]): string {
  if (b.status === "failed") return b.error ?? "";
  if (b.status !== "done") return b.error ? `Trying again. ${b.error}` : "";
  const files = b.newFiles ? `, and ${plural(b.newFiles, "new uploaded file")}` : "";
  return `${b.path} · ${size(b.bytes)}${files}.${b.missing ? ` ${plural(b.missing, "upload")} couldn't be read and ${b.missing === 1 ? "is" : "are"} missing from this backup.` : ""}${b.error ? ` ${b.error}` : ""}`;
}

const FOLDER = "BACKUP_DIR=/mnt/backups/pentest";
const BUCKET = "BACKUP_S3_ENDPOINT=https://s3.eu-north-1.amazonaws.com\nBACKUP_S3_REGION=eu-north-1\nBACKUP_S3_BUCKET=your-backups\nBACKUP_S3_ACCESS_KEY_ID=\nBACKUP_S3_SECRET_ACCESS_KEY=";
</script>

<template>
  <AppPage title="Backups" description="An encrypted copy of everything, made every night: findings, reports, people, settings and uploaded files.">
    <template #actions>
      <Button v-if="plan?.place" variant="primary" :loading="asking || data?.busy" :disabled="!data?.workerRuns" @click="backUpNow">Back up now</Button>
    </template>

    <template v-if="data">
      <Notice v-if="!data.workerRuns" tone="danger" class="mb-5" role="status">
        The worker isn't running, so nothing is backed up. Start it on the server.
      </Notice>

      <SettingsSection v-if="plan && isSet" title="Status">
        <Notice v-if="plan.problem" tone="danger" role="status">
          {{ plan.problem }}
        </Notice>
        <dl v-else class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-xs text-muted">Last successful backup</dt>
            <dd class="font-medium text-ink">{{ data.lastGood ? timeAgo(data.lastGood) : "None yet" }}</dd>
          </div>
          <div>
            <dt class="text-xs text-muted">Runs every night at</dt>
            <dd class="font-medium text-ink">{{ plan.time }} <span class="font-normal text-muted">({{ plan.zone }})</span></dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-xs text-muted">{{ plan.place?.kind === "bucket" ? "Stored in the bucket" : "Stored in the folder" }}</dt>
            <dd class="text-ink [overflow-wrap:anywhere]">{{ plan.place?.label }}</dd>
          </div>
        </dl>
        <template v-if="plan.place">
          <p class="text-xs leading-relaxed text-muted">{{ kept }}</p>
          <p v-if="plan.uploadsElsewhere" class="flex gap-2 rounded-md bg-info-soft px-3 py-2 text-sm text-ink-2">
            <Icon name="info" :size="15" class="mt-0.5 shrink-0 text-info" />Uploaded files are stored in a separate bucket and aren't included. Back up that bucket with your storage provider's tools.
          </p>
          <Notice v-if="plan.sameBucket">
            Backups are stored in the same bucket as the uploads, so if you lose the bucket you lose both. Use a separate bucket, with an access key that can't delete.
          </Notice>
          <Notice v-if="!data.emailOn">
            Email is off, so nobody is notified when a backup fails. <NuxtLink to="/settings/email" class="font-medium text-accent underline">Set it up</NuxtLink>
          </Notice>
        </template>
      </SettingsSection>

      <SettingsSection v-else-if="plan" title="Set up backups" description="Backups are configured on the server, so nobody can turn them off from here.">
        <p class="text-sm text-ink-2">Add one of these to <code class="font-mono text-xs text-ink">.env</code> and restart the app. The first backup starts right away.</p>
        <div>
          <h3 class="text-sm font-medium text-ink">A folder</h3>
          <p class="mb-2 text-xs text-muted">Use another disk or machine. If the backup is on the same disk, you lose both at once.</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ FOLDER }}</CodeSample>
        </div>
        <div>
          <h3 class="text-sm font-medium text-ink">An S3 bucket</h3>
          <p class="mb-2 text-xs text-muted">Instead of a folder. Don't use the bucket for uploads. Use an access key that can add files but not delete them, so somebody who breaks into this server can't delete the backups.</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ BUCKET }}</CodeSample>
        </div>
        <p class="text-xs text-muted">The permissions that key needs, and all other settings: docs/OPERATIONS.md, “Back up”.</p>
      </SettingsSection>

      <SettingsSection title="Encryption key" description="The key is never included in a backup.">
        <Notice icon="key-round">
          Backups are encrypted with <code class="font-mono text-xs text-ink">SECRETS_KEY</code> and can't be restored without it. The key is in <code class="font-mono text-xs text-ink">.env</code> on the server. Keep a copy in a password manager or a safe, and check now that you have one.
        </Notice>
      </SettingsSection>

      <SettingsSection v-if="data.latest.length" title="Latest backups" description="Each backup is verified before it is marked as done.">
        <ul class="divide-y divide-line">
          <li v-for="b in data.latest" :key="b.id" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
            <span class="min-w-0 truncate text-sm text-ink" :title="fullDate(b.at)">{{ formatDate(b.at, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }}</span>
            <StatusMark v-if="b.status === 'done' && (b.missing || b.error)" tone="warning" label="Done with errors" />
            <StatusMark v-else :tone="RESULT[b.status].tone" :label="RESULT[b.status].label" />
            <span v-if="about(b) || b.startedBy" class="w-full text-xs text-muted [overflow-wrap:anywhere]">{{ about(b) }}{{ b.startedBy ? ` Started by ${b.startedBy}.` : "" }}</span>
          </li>
        </ul>
      </SettingsSection>

      <SettingsSection v-if="isSet" title="Restore" description="Restoring replaces everything, so it can only be done on the server.">
        <div>
          <p class="mb-2 text-sm text-ink-2">Check that the latest backup can be read. This changes nothing:</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ data.commands.check }} latest</CodeSample>
        </div>
        <div>
          <p class="mb-2 text-sm text-ink-2">List the backups and restore one. The backup is verified first, and the current data is backed up before it is replaced:</p>
          <CodeSample class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ data.commands.restore }}</CodeSample>
        </div>
      </SettingsSection>
    </template>
  </AppPage>
</template>
