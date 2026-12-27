<script setup lang="ts">
import type { AwayItem } from "~/components/settings/AwayList.vue";

useHead({ title: "Your account" });

interface Account {
  email: string;
  name: string;
  title: string;
  phone: string;
  role: string;
  hasPassword: boolean;
  identities: { provider: string; email: string | null }[];
  passkeys: { id: string; name: string; synced: boolean; createdAt: string; lastUsedAt: string | null }[];
  passkeyState: "on" | "off" | "not_set_up";
  confirmsWithPassword: boolean;
  secondStep: { since: string | null; recoveryCodesLeft: number; offered: boolean; required: boolean };
  sessions: { id: string; method: string; ip: string; device: string; signedInAt: string; lastSeenAt: string; current: boolean }[];
}
const [{ data, refresh }, { data: away, refresh: refreshAway }, { data: connected, refresh: refreshConnected }] = await Promise.all([
  useFetch<Account>("/api/account"),
  useFetch<{ items: AwayItem[] }>("/api/away"),
  useFetch("/api/account/connections"),
]);
const { refresh: refreshMe } = useMe();
const { offered: offersAway, changes: awayChanges } = useTimeAway();
watch(awayChanges, () => refreshAway());
const profile = reactive({ name: "", title: "", phone: "" });
watch(data, (d) => d && Object.assign(profile, { name: d.name, title: d.title, phone: d.phone }), { immediate: true });
const dirty = computed(() => !!data.value && (profile.name !== data.value.name || profile.title !== data.value.title || profile.phone !== data.value.phone));

async function saveProfile() {
  await api("/api/account", { method: "PATCH", body: { ...profile } });
  await Promise.all([refresh(), refreshMe()]);
  toast.success("Profile saved");
}

const pw = reactive({ current: "", next: "", repeat: "" });
const pwError = computed(() => (pw.next && pw.next.length < 10 ? "Use at least 10 characters." : pw.repeat && pw.repeat !== pw.next ? "The passwords don't match." : null));
async function changePassword() {
  const r = await api<{ signedOut: number; apps: number }>("/api/account/password", { method: "POST", body: { current: pw.current, next: pw.next } });
  Object.assign(pw, { current: "", next: "", repeat: "" });
  await refresh();
  toast.success(data.value?.hasPassword ? "Password changed" : "Password set", r.signedOut + r.apps ? { description: `Ended ${[r.signedOut && plural(r.signedOut, "other session"), r.apps && plural(r.apps, "connected app")].filter(Boolean).join(" and ")}.` } : undefined);
}
async function endSession(id: string) {
  await api(`/api/account/sessions/${id}`, { method: "DELETE" });
  await refresh();
  toast.success("Session ended");
}
const METHOD: Record<string, string> = { password: "Password", "password+code": "Password and code", microsoft: "Microsoft", oidc: "Single sign-on", passkey: "Passkey" };
</script>

<template>
  <PageBody width="md">
    <PageHeader title="Your account" :description="data ? `Signed in as ${data.email}, with the ${data.role} role.` : undefined" />

    <form @submit.prevent="saveProfile">
      <SettingsSection title="Profile" description="Your name and title are shown on your findings, comments, reviews and in the audit log. The people you work with also see how to reach you.">
        <div class="flex items-start gap-3">
          <Avatar :name="profile.name || '?'" :size="40" class="mt-5" />
          <div class="grid flex-1 gap-3 sm:grid-cols-2">
            <TextField v-model="profile.name" label="Name" />
            <TextField v-model="profile.title" label="Title" />
            <TextField v-model="profile.phone" label="Phone" type="tel" autocomplete="tel" placeholder="Optional" />
          </div>
        </div>
        <div class="flex justify-end">
          <Button type="submit" variant="primary" :disabled="!dirty">Save profile</Button>
        </div>
      </SettingsSection>
    </form>

    <SettingsSection v-if="offersAway" title="Time away" description="So that nobody books you for a test while you're on holiday or at a conference. Whoever plans tests sees this. Don't add sick leave.">
      <TimeAway :items="away?.items ?? []" />
    </SettingsSection>

    <form @submit.prevent="changePassword">
      <SettingsSection :title="data?.hasPassword ? 'Password' : 'Set a password'" :description="data?.hasPassword ? 'Changing it signs you out on your other devices, and apps you connected have to connect again. Your passkeys keep working.' : 'You sign in through your organisation. A password is optional.'">
        <TextField v-if="data?.hasPassword" v-model="pw.current" label="Current password" type="password" autocomplete="current-password" />
        <div class="grid gap-3 sm:grid-cols-2">
          <TextField v-model="pw.next" label="New password" type="password" autocomplete="new-password" />
          <TextField v-model="pw.repeat" label="Repeat" type="password" autocomplete="new-password" :error="pwError" />
        </div>
        <div class="flex justify-end">
          <Button type="submit" variant="secondary" :disabled="!pw.next || !!pwError || pw.next !== pw.repeat || (data?.hasPassword && !pw.current)">{{ data?.hasPassword ? "Change password" : "Set password" }}</Button>
        </div>
      </SettingsSection>
    </form>

    <SecondStepSection v-if="data && (data.secondStep.offered || data.secondStep.since)" v-bind="data.secondStep" @changed="refresh" />

    <PasskeysSection
      v-if="data"
      :passkeys="data.passkeys"
      :state="data.passkeyState"
      :confirms-with-password="data.confirmsWithPassword"
      :device-name="data.sessions.find((s) => s.current)?.device ?? ''"
      @changed="refresh"
    />

    <SettingsSection title="Sessions" description="Where you're signed in. End any session you don't recognise.">
      <ul class="divide-y divide-line rounded-sm border border-line">
        <li v-for="s in data?.sessions ?? []" :key="s.id" class="flex items-center gap-3 px-4 py-3">
          <Icon :name="/iOS|Android/.test(s.device) ? 'smartphone' : 'monitor'" :size="16" class="shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <p class="text-sm text-ink">
              {{ s.device }}
              <Badge v-if="s.current" tone="success" class="ml-1">This device</Badge>
            </p>
            <p class="text-xs text-muted">{{ METHOD[s.method.replace("sso:", "")] ?? s.method }}, active {{ timeAgo(s.lastSeenAt) }}{{ s.ip ? ` from ${s.ip}` : "" }}</p>
          </div>
          <Button v-if="!s.current" size="xs" variant="ghost" @click="endSession(s.id)">End</Button>
        </li>
      </ul>
    </SettingsSection>

    <SettingsSection v-if="connected?.mayConnect || connected?.items.length" title="Connected apps" description="Apps you signed in to Flawtrail from, such as Claude Code. Each works as an agent of its own, unless you let it write in your name, and reaches only what you let it in to.">
      <ConnectedApps :apps="connected.items" :address="connected.mayConnect ? connected.address : null" @changed="refreshConnected()" />
    </SettingsSection>

    <SettingsSection v-if="data?.identities.length" title="Connected sign-in">
      <ul class="flex flex-col gap-1 text-sm">
        <li v-for="i in data.identities" :key="i.provider" class="text-ink-2">{{ METHOD[i.provider] ?? i.provider }}{{ i.email ? ` (${i.email})` : "" }}</li>
      </ul>
    </SettingsSection>
  </PageBody>
</template>
