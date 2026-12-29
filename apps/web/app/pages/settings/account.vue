<script setup lang="ts">
import type { AwayItem } from "~/components/settings/AwayList.vue";

useHead({ title: $t("settings.menu.account") });

interface Account {
  email: string;
  name: string;
  title: string;
  phone: string;
  locale: string | null;
  organisationLanguage: string;
  role: string;
  hasPassword: boolean;
  identities: { provider: string; email: string | null }[];
  passkeys: { id: string; name: string; synced: boolean; createdAt: string; lastUsedAt: string | null }[];
  passkeyState: "on" | "off" | "not_set_up";
  confirmsWithPassword: boolean;
  secondStep: { since: string | null; recoveryCodesLeft: number; offered: boolean; required: boolean };
  sessions: { id: string; method: string; ip: string; device: string; signedInAt: string; lastSeenAt: string; current: boolean }[];
}
const [account, awayList, connections, ownKeys] = await Promise.all([
  useFetch<Account>("/api/account"),
  useFetch<{ items: AwayItem[] }>("/api/away"),
  useFetch("/api/account/connections"),
  useFetch("/api/account/keys"),
]);
const { data, refresh } = mustLoad(account);
const { data: away, refresh: refreshAway } = mustLoad(awayList);
const { data: connected, refresh: refreshConnected } = mustLoad(connections);
const { data: keys, refresh: refreshKeys } = mustLoad(ownKeys);
const makingKey = ref(false);
const origin = useAppOrigin();
const { refresh: refreshMe } = useMe();
const { offered: offersAway, changes: awayChanges } = useTimeAway();
watch(awayChanges, () => refreshAway());
const profile = reactive({ name: "", title: "", phone: "" });
watch(data, (d) => d && Object.assign(profile, { name: d.name, title: d.title, phone: d.phone }), { immediate: true });
const dirty = computed(() => !!data.value && (profile.name !== data.value.name || profile.title !== data.value.title || profile.phone !== data.value.phone));

async function saveProfile() {
  await api("/api/account", { method: "PATCH", body: { ...profile } });
  await Promise.all([refresh(), refreshMe()]);
  toast.success($t("account.profile.saved"));
}

const pw = reactive({ current: "", next: "", repeat: "" });
const pwError = computed(() => (pw.next && pw.next.length < 10 ? $t("signin.newPassword.tooShort") : pw.repeat && pw.repeat !== pw.next ? $t("signin.newPassword.differs") : null));
async function changePassword() {
  const r = await api<{ signedOut: number; apps: number; keys: number }>("/api/account/password", { method: "POST", body: { current: pw.current, next: pw.next } });
  Object.assign(pw, { current: "", next: "", repeat: "" });
  await Promise.all([refresh(), refreshConnected(), refreshKeys()]);
  const ended = [r.signedOut && $t("account.password.sessionsEnded", { count: r.signedOut }), r.apps && $t("account.password.appsEnded", { count: r.apps }), r.keys && $t("account.password.keysRevoked", { count: r.keys })].filter(Boolean).join(" ");
  toast.success(data.value?.hasPassword ? $t("account.password.changed") : $t("account.password.isSet"), ended ? { description: ended } : undefined);
}
async function endSession(id: string) {
  await api(`/api/account/sessions/${id}`, { method: "DELETE" });
  await refresh();
  toast.success($t("account.sessions.ended"));
}
const METHOD: Record<string, string> = { password: $t("app.common.password"), "password+code": $t("account.sessions.passwordAndCode"), microsoft: "Microsoft", oidc: $t("account.sessions.singleSignOn"), passkey: $t("account.sessions.passkey") };
</script>

<template>
  <AppPage :title="$t('settings.menu.account')" :description="data ? $t('account.signedInAs', { email: data.email, role: data.role }) : undefined">

    <form @submit.prevent="saveProfile">
      <SettingsSection :title="$t('account.profile.title')" :description="$t('account.profile.about')">
        <div class="flex items-start gap-3">
          <Avatar :name="profile.name || '?'" :size="40" class="mt-5" />
          <div class="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
            <TextField v-model="profile.name" :label="$t('app.common.name')" autocomplete="name" />
            <TextField v-model="profile.title" :label="$t('account.profile.jobTitle')" autocomplete="organization-title" />
            <TextField v-model="profile.phone" :label="$t('account.profile.phone')" type="tel" autocomplete="tel" :placeholder="$t('app.common.optional')" />
          </div>
        </div>
        <div class="flex justify-end">
          <Button type="submit" variant="primary" :disabled="!dirty">{{ $t("account.profile.save") }}</Button>
        </div>
      </SettingsSection>
    </form>

    <LanguageSection v-if="data" :locale="data.locale" :organisation="data.organisationLanguage" />

    <SettingsSection v-if="offersAway" :title="$t('account.away.title')" :description="$t('account.away.accountAbout')">
      <TimeAway :items="away?.items ?? []" />
    </SettingsSection>

    <form @submit.prevent="changePassword">
      <SettingsSection :title="data?.hasPassword ? $t('app.common.password') : $t('account.password.setTitle')" :description="data?.hasPassword ? $t('account.password.about') : $t('account.password.optional')">
        <TextField v-if="data?.hasPassword" v-model="pw.current" :label="$t('account.password.current')" type="password" autocomplete="current-password" />
        <div class="grid gap-3 sm:grid-cols-2">
          <TextField v-model="pw.next" :label="$t('app.common.newPassword')" type="password" autocomplete="new-password" />
          <TextField v-model="pw.repeat" :label="$t('account.password.repeat')" type="password" autocomplete="new-password" :error="pwError" />
        </div>
        <div class="flex justify-end">
          <Button type="submit" variant="secondary" :disabled="!pw.next || !!pwError || pw.next !== pw.repeat || (data?.hasPassword && !pw.current)">{{ data?.hasPassword ? $t("account.password.change") : $t("account.password.set") }}</Button>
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

    <SettingsSection :title="$t('account.sessions.title')" :description="$t('account.sessions.about')">
      <ul class="divide-y divide-line rounded-sm border border-line">
        <li v-for="s in data?.sessions ?? []" :key="s.id" class="flex items-center gap-3 px-4 py-3">
          <Icon :name="/iOS|Android/.test(s.device) ? 'smartphone' : 'monitor'" :size="16" class="shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <p class="text-sm text-ink">
              {{ s.device }}
              <Badge v-if="s.current" tone="success" class="ml-1">{{ $t("account.sessions.thisDevice") }}</Badge>
            </p>
            <p class="text-xs text-muted">{{ $t(s.ip ? "account.sessions.activeFrom" : "account.sessions.active", { how: METHOD[s.method.replace("sso:", "")] ?? s.method, when: timeAgo(s.lastSeenAt), address: s.ip }) }}</p>
          </div>
          <Button v-if="!s.current" size="xs" variant="ghost" @click="endSession(s.id)">{{ $t("app.common.end") }}</Button>
        </li>
      </ul>
    </SettingsSection>

    <SettingsSection v-if="keys?.may || keys?.items.length" :title="$t('settings.keys.title')" :description="$t('settings.keys.about')">
      <OwnKeys :keys="keys.items" @changed="refreshKeys()" />
      <div v-if="keys.may" class="flex justify-end"><Button variant="secondary" icon="plus" @click="makingKey = true">{{ $t("settings.keys.newKey") }}</Button></div>
      <OwnKeyDialog v-model:open="makingKey" :origin="origin" @made="refreshKeys()" />
    </SettingsSection>

    <SettingsSection v-if="connected?.mayConnect || connected?.items.length" :title="$t('account.apps.title')" :description="$t('account.apps.about')">
      <ConnectedApps :apps="connected.items" :address="connected.mayConnect ? connected.address : null" @changed="refreshConnected()" />
    </SettingsSection>

    <SettingsSection v-if="data?.identities.length" :title="$t('account.connectedSignIn')">
      <ul class="flex flex-col gap-1 text-sm">
        <li v-for="i in data.identities" :key="i.provider" class="text-ink-2">{{ METHOD[i.provider] ?? i.provider }}{{ i.email ? ` (${i.email})` : "" }}</li>
      </ul>
    </SettingsSection>
  </AppPage>
</template>
