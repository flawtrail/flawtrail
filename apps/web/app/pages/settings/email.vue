<script setup lang="ts">
import { SMTP_SECURITY, type SmtpSecurity } from "@flawtrail/core";
import { Button, Notice, Segmented, StatusMark, Switch, TextField, toast, type Tone } from "@flawtrail/ui";

// The mail server, what an email may say, and how the latest ones went. The
// worker sends; each person chooses what they get under Notifications.

useHead({ title: "Email" });

interface EmailSettings {
  enabled: boolean;
  host: string;
  port: number;
  security: SmtpSecurity;
  user: string;
  passwordSet: boolean;
  from: string;
  details: boolean;
  problem: string | null;
  localOnly: boolean;
  origin: string | null;
  latest: { person: { id: string; name: string }; status: string; error: string | null; at: string; about: number }[];
}
const { data, refresh } = mustLoad(await useFetch<EmailSettings>("/api/settings/email"));
const form = reactive({ host: "", port: "587", security: "starttls" as SmtpSecurity, user: "", password: "", from: "", details: false });
function reset() {
  if (!data.value) return;
  const { host, port, security, user, from, details } = data.value;
  Object.assign(form, { host, port: String(port), security, user, password: "", from, details });
}
reset();

const securities = (Object.keys(SMTP_SECURITY) as SmtpSecurity[]).map((value) => ({ value, label: SMTP_SECURITY[value].label }));
function chooseSecurity(to: SmtpSecurity) {
  // Follow with the usual port, unless somebody chose their own.
  if (port.value === SMTP_SECURITY[form.security].port) form.port = String(SMTP_SECURITY[to].port);
  form.security = to;
}

const host = computed(() => form.host.trim().toLowerCase());
const port = computed(() => Number(form.port));
const moved = computed(() => !!data.value && (host.value !== data.value.host || port.value !== data.value.port || form.security !== data.value.security));
const needsPassword = computed(() => moved.value && !!data.value?.passwordSet && !!form.user.trim() && !form.password);
const dirty = computed(() => !!data.value && (moved.value || !!form.password || form.user.trim() !== data.value.user || form.from.trim() !== data.value.from || form.details !== data.value.details));

const saving = ref(false);
async function save() {
  saving.value = true;
  try {
    await api("/api/settings/email", {
      method: "PATCH",
      body: { host: host.value, port: port.value, security: form.security, user: form.user.trim(), password: form.password || undefined, from: form.from.trim(), details: form.details },
    });
    await refresh();
    reset();
    toast.success("Email settings saved");
  } catch {
    // The toast says why, and what was typed stays.
  } finally {
    saving.value = false;
  }
}
async function removePassword() {
  await api("/api/settings/email", { method: "PATCH", body: { password: "" } });
  await refresh();
  toast.success("Password removed");
}
async function setEnabled(on: boolean) {
  await api("/api/settings/email", { method: "PATCH", body: { enabled: on } }).catch(() => undefined);
  await refresh();
  if (data.value?.enabled === on) toast.success(on ? "Email is on" : "Email is off", on ? undefined : { description: "Emails in the queue won't be sent." });
}
const testing = ref(false);
async function test() {
  testing.value = true;
  try {
    const r = await api<{ ok: boolean; to: string; error?: string }>("/api/settings/email-test", { method: "POST" });
    if (r.ok) toast.success("Test email sent", { description: `Check the inbox and spam folder of ${r.to}, also among spam.` });
    else toast.error("The test wasn't sent", { description: r.error });
  } finally {
    testing.value = false;
  }
}

const RESULT: Record<string, { label: string; tone: Tone }> = {
  sent: { label: "Sent", tone: "success" },
  sending: { label: "On its way", tone: "info" },
  queued: { label: "Trying again", tone: "warning" },
  failed: { label: "Not sent", tone: "danger" },
};
</script>

<template>
  <AppPage title="Email" description="Email people when they have something to do, such as a finding to fix, a due date, a retest or a review. Events within a couple of minutes are sent as one email. Each person chooses what to get under Notifications.">

    <template v-if="data">
      <SettingsSection title="Status" description="Emails are sent as soon as this is on.">
        <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
          <div>
            <p class="text-sm font-medium text-ink">{{ data.enabled ? "On" : "Off" }}</p>
            <p class="text-xs text-muted">{{ data.problem ?? (data.enabled ? "Emails are being sent." : "Ready. Send yourself a test first.") }}</p>
          </div>
          <Switch :model-value="data.enabled" :disabled="!data.enabled && !!data.problem" size="md" aria-label="Email on" @update:model-value="setEnabled" />
        </div>
        <Notice v-if="data.localOnly">
          Links in the emails lead to {{ data.origin }}, which only opens on this computer. Set NUXT_PUBLIC_ORIGIN to the address people use.
        </Notice>
        <p v-else-if="data.origin" class="text-xs text-muted">Links in the emails lead to {{ data.origin }}.</p>
      </SettingsSection>

      <form @submit.prevent="save">
        <SettingsSection title="Mail server" description="Any SMTP server. Its certificate is checked. The password is stored encrypted and never shown again.">
          <div class="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-4">
            <TextField v-model="form.host" label="Server" placeholder="mail.example.com" autocomplete="off" spellcheck="false" />
            <TextField v-model="form.port" label="Port" autocomplete="off" />
          </div>
          <Field label="Encryption" :help="SMTP_SECURITY[form.security].help">
            <Segmented :model-value="form.security" aria-label="Encryption" class="self-start" :options="securities" @update:model-value="(v) => v && chooseSecurity(v as SmtpSecurity)" />
          </Field>
          <Notice v-if="form.security === 'none'" role="status">
            Without encryption, anyone on the network path can read and change the emails{{ form.user.trim() ? ", and read the user name and password" : "" }}. Use this only for a server on the same machine or in a closed network.
          </Notice>
          <div class="grid items-start gap-4 @lg/fields:grid-cols-2">
            <TextField v-model="form.user" label="User name" autocomplete="off" spellcheck="false" help="Leave empty if the server doesn't need one." />
            <div class="flex items-start gap-2">
              <TextField
                v-model="form.password"
                type="password"
                autocomplete="new-password"
                label="Password"
                class="flex-1"
                :placeholder="data.passwordSet && !moved ? 'Stored. Type to replace.' : ''"
                :help="needsPassword ? 'Enter the password again. The stored one is only used with the server, port and encryption it was saved for.' : 'If you change the server, port or encryption, you have to enter it again.'"
              />
              <Button v-if="data.passwordSet && !data.enabled" variant="ghost" class="mt-6.5" @click="removePassword">Remove</Button>
            </div>
          </div>
          <TextField v-model="form.from" type="email" label="From address" placeholder="pentest@example.com" autocomplete="off" help="An address the mail server lets you send from. Replies go there, so use one that somebody reads." />
        </SettingsSection>

        <SettingsSection title="Email content" description="Mailboxes are not a safe place for details about open vulnerabilities: email is copied, forwarded and kept for years.">
          <Switch v-model="form.details" label="Include finding titles" help="Adds each finding's number, title, severity and due date. A title can reveal what the vulnerability is and where. When off, emails only say what needs doing, how many, and for which system or engagement code." />
          <p class="text-xs text-muted">Descriptions, evidence, comments and affected targets are never included. People follow a link and sign in to see them.</p>
        </SettingsSection>

        <SaveBar :dirty="dirty" :saving="saving" class="mb-5">
          <Button variant="secondary" :disabled="!!data.problem || dirty" :loading="testing" @click="test">Send me a test email</Button>
          <p v-if="dirty" class="text-xs text-muted">Save first. The test uses the saved settings.</p>
        </SaveBar>
      </form>

      <SettingsSection title="Latest emails" description="Shows whether the mail server accepted each email, not whether it was delivered. Kept for 30 days.">
        <ul v-if="data.latest.length" class="divide-y divide-line">
          <li v-for="(e, i) in data.latest" :key="i" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
            <span class="min-w-0 truncate text-sm text-ink">{{ e.person.name }}</span>
            <span class="flex items-center gap-3 text-xs text-muted">{{ timeAgo(e.at) }}<StatusMark :tone="RESULT[e.status]!.tone" :label="RESULT[e.status]!.label" /></span>
            <span class="w-full text-xs text-muted">{{ plural(e.about, "event") }}{{ e.error ? `. ${e.error}` : "" }}</span>
          </li>
        </ul>
        <p v-else class="text-sm text-muted">No emails sent yet.</p>
      </SettingsSection>
    </template>
  </AppPage>
</template>
