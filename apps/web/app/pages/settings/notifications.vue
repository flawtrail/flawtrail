<script setup lang="ts">
import { EMAIL_KINDS, emailKindsFor, type EmailKind } from "@flawtrail/core";
import { EmptyState, Notice, Switch } from "@flawtrail/ui";

// What this person wants an email about. Only what their role can get is here.

useHead({ title: "Notifications" });

const { user, can } = useMe();
const { data } = mustLoad(await useFetch<{ enabled: boolean; email: string; off: EmailKind[] }>("/api/account/notifications"));
const kinds = computed(() => emailKindsFor(user.value?.permissions).map((key) => ({ key, ...EMAIL_KINDS[key] })));

async function set(kind: EmailKind, on: boolean) {
  const flip = (to: boolean) => {
    const off = data.value!.off.filter((k) => k !== kind);
    data.value = { ...data.value!, off: to ? off : [...off, kind] };
  };
  flip(on);
  await api("/api/account/notifications", { method: "PATCH", body: { kind, on } }).catch(() => flip(!on));
}
</script>

<template>
  <AppPage title="Notifications" description="Choose when to get an email. You are never emailed about your own changes, and events within a couple of minutes are sent as one email.">

    <template v-if="data && kinds.length">
      <Notice v-if="!data.enabled" class="mb-5">
        <template v-if="can('settings.manage')">Email is off, so nothing is sent. <NuxtLink to="/settings/email" class="font-medium text-accent underline">Set it up</NuxtLink></template>
        <template v-else>Email is off, so nothing is sent. Your choices take effect when an administrator turns it on.</template>
      </Notice>
      <SettingsSection title="Email me about" :description="`Sent to ${data.email}. Changes are saved automatically.`">
        <Switch v-for="k in kinds" :key="k.key" :model-value="!data.off.includes(k.key)" :label="k.label" :help="k.help" @update:model-value="(v: boolean) => set(k.key, v)" />
      </SettingsSection>
    </template>
    <EmptyState v-else-if="data" icon="bell" title="No notifications for your role" description="Emails are only sent about things to do. Your role can only read, so there is nothing to send." compact />
  </AppPage>
</template>
