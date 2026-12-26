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
const { data, refresh } = await useFetch<EmailSettings>("/api/settings/email");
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
  if (data.value?.enabled === on) toast.success(on ? "Email is on" : "Email is off", on ? undefined : { description: "What was waiting to go out isn't sent." });
}
const testing = ref(false);
async function test() {
  testing.value = true;
  try {
    const r = await api<{ ok: boolean; to: string; error?: string }>("/api/settings/email-test", { method: "POST" });
    if (r.ok) toast.success("The mail server took it", { description: `Look for it in ${r.to}, also among spam.` });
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
  <PageBody width="md">
    <PageHeader title="Email" description="Tell people when something waits for them: a finding to fix, a deadline, a retest, a review. What happens within a couple of minutes arrives as one email, and everyone chooses under Notifications what they want to hear about." />

    <template v-if="data">
      <SettingsSection title="Status" description="Emails go out as soon as this is on.">
        <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
          <div>
            <p class="text-sm font-medium text-ink">{{ data.enabled ? "On" : "Off" }}</p>
            <p class="text-xs text-muted">{{ data.problem ?? (data.enabled ? "People hear about what waits for them." : "Ready. Send yourself a test first.") }}</p>
          </div>
          <Switch :model-value="data.enabled" :disabled="!data.enabled && !!data.problem" size="md" aria-label="Email on" @update:model-value="setEnabled" />
        </div>
        <Notice v-if="data.localOnly">
          Links in the emails lead to {{ data.origin }}, which only opens on this computer. Set NUXT_PUBLIC_ORIGIN to the address people use.
        </Notice>
        <p v-else-if="data.origin" class="text-xs text-muted">Links in the emails lead to {{ data.origin }}.</p>
      </SettingsSection>

      <form @submit.prevent="save">
        <SettingsSection title="Mail server" description="Any server that takes mail over SMTP. Its certificate is checked, and the password is stored encrypted and never shown again.">
          <div class="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
            <TextField v-model="form.host" label="Server" placeholder="mail.example.com" autocomplete="off" spellcheck="false" />
            <TextField v-model="form.port" label="Port" autocomplete="off" />
          </div>
          <Field label="Encryption" :help="SMTP_SECURITY[form.security].help">
            <Segmented :model-value="form.security" aria-label="Encryption" class="self-start" :options="securities" @update:model-value="(v) => v && chooseSecurity(v as SmtpSecurity)" />
          </Field>
          <Notice v-if="form.security === 'none'" role="status">
            Anybody on the way to the mail server can read the emails{{ form.user.trim() ? ", the user name and the password" : "" }}, and change them. Use this only for a server on the same machine or in a closed network.
          </Notice>
          <TextField v-model="form.user" label="User name" autocomplete="off" spellcheck="false" help="Leave empty when the server doesn't ask for one." />
          <div class="flex items-start gap-2">
            <TextField
              v-model="form.password"
              type="password"
              autocomplete="new-password"
              label="Password"
              class="flex-1"
              :placeholder="data.passwordSet && !moved ? 'Stored. Type to replace.' : ''"
              :help="needsPassword ? 'Fill it in again. The stored one was given for another server, port or encryption, and is never sent anywhere else.' : 'Changing the server, port or encryption clears it.'"
            />
            <Button v-if="data.passwordSet && !data.enabled" variant="ghost" class="mt-6.5" @click="removePassword">Remove</Button>
          </div>
          <TextField v-model="form.from" type="email" label="Emails come from" placeholder="pentest@example.com" autocomplete="off" help="An address the mail server lets you send as. Replies go there, not to this app, so choose one that somebody reads." />
        </SettingsSection>

        <SettingsSection title="What an email says" description="An inbox is not a safe place for open weaknesses: mail is copied, forwarded and kept for years.">
          <Switch v-model="form.details" label="Name the findings" help="Adds each finding's number, title, severity and deadline. Titles are written by people, so they can give away what is wrong and where. Without this an email says only what kind of thing waits, how many, and for which system or engagement code." />
          <p class="text-xs text-muted">Descriptions, evidence, comments and the list of affected addresses are never in an email. Everything else is behind a link, where people sign in.</p>
        </SettingsSection>

        <div class="mb-5 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-5">
          <p v-if="dirty" class="mr-auto text-xs text-muted">A test uses the saved settings, so save first.</p>
          <Button variant="ghost" :disabled="!!data.problem || dirty" :loading="testing" @click="test">Send a test to me</Button>
          <Button type="submit" variant="primary" :loading="saving">Save changes</Button>
        </div>
      </form>

      <SettingsSection title="Latest emails" description="Whether they got through to the mail server. What happens after that, only the mail server knows. Kept for 30 days.">
        <ul v-if="data.latest.length" class="divide-y divide-line">
          <li v-for="(e, i) in data.latest" :key="i" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0">
            <span class="min-w-0 truncate text-sm text-ink">{{ e.person.name }}</span>
            <span class="flex items-center gap-3 text-xs text-muted">{{ timeAgo(e.at) }}<StatusMark :tone="RESULT[e.status]!.tone" :label="RESULT[e.status]!.label" /></span>
            <span class="w-full text-xs text-muted">{{ plural(e.about, "thing") }} in it{{ e.error ? `. ${e.error}` : "" }}</span>
          </li>
        </ul>
        <p v-else class="text-sm text-muted">Nothing sent yet.</p>
      </SettingsSection>
    </template>
  </PageBody>
</template>
