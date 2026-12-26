<script setup lang="ts">
import { EMAIL_KINDS, emailKindsFor, type EmailKind } from "@flawtrail/core";
import { EmptyState, Notice, Switch } from "@flawtrail/ui";

// What this person wants an email about. Only what their role can get is here.

useHead({ title: "Notifications" });

const { user, can } = useMe();
const { data } = await useFetch<{ enabled: boolean; email: string; off: EmailKind[] }>("/api/account/notifications");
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
  <PageBody width="md">
    <PageHeader title="Notifications" description="An email when something waits for you, so you don't have to look. Never about what you did yourself, and what happens within a couple of minutes arrives as one." />

    <template v-if="data && kinds.length">
      <Notice v-if="!data.enabled" class="mb-5">
        <template v-if="can('settings.manage')">Email isn't turned on, so nothing is sent yet. <NuxtLink to="/settings/email" class="font-medium text-accent underline">Set it up</NuxtLink></template>
        <template v-else>Email isn't turned on here, so nothing is sent yet. What you choose counts once an administrator does.</template>
      </Notice>
      <SettingsSection title="Email me about" :description="`Sent to ${data.email}. Saved as you choose.`">
        <Switch v-for="k in kinds" :key="k.key" :model-value="!data.off.includes(k.key)" :label="k.label" :help="k.help" @update:model-value="(v: boolean) => set(k.key, v)" />
      </SettingsSection>
    </template>
    <EmptyState v-else-if="data" icon="bell" title="Nothing to choose" description="Emails are about things that wait for someone to do something. Your role reads, so nothing waits for you." compact />
  </PageBody>
</template>
