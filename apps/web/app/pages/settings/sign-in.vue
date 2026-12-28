<script setup lang="ts">
useHead({ title: "Sign-in" });

interface Provider {
  id: "microsoft" | "oidc";
  label: string;
  enabled: boolean;
  ready: boolean;
  fromEnv: boolean;
  clientId: string;
  secretHint: string;
  tenant: string;
  issuer: string;
  scopes: string;
  autoProvision: boolean;
  defaultRoleKey: string;
  allowedDomains: string;
  groupSync: boolean;
  groupsClaim: string;
  callbackUrl: string;
}
const { data, refresh } = await useFetch<{ passwordLogin: boolean; passkeyLogin: boolean; passkeysReady: boolean; passkeyPeople: number; twoFactorRequired: boolean; mayRequireSecondStep: boolean; passwordPeople: number; secondStepPeople: number; roles: { key: string; name: string }[]; providers: Provider[] }>("/api/settings/sign-in");
const forms = reactive<Record<string, Omit<Provider, "id" | "ready" | "fromEnv" | "secretHint" | "callbackUrl"> & { clientSecret: string }>>({});
watch(
  data,
  (d) => {
    for (const p of d?.providers ?? []) {
      forms[p.id] = { label: p.label, enabled: p.enabled, clientId: p.clientId, clientSecret: "", tenant: p.tenant, issuer: p.issuer, scopes: p.scopes, autoProvision: p.autoProvision, defaultRoleKey: p.defaultRoleKey, allowedDomains: p.allowedDomains, groupSync: p.groupSync, groupsClaim: p.groupsClaim };
    }
  },
  { immediate: true },
);
const TITLES = { microsoft: "Microsoft Entra ID", oidc: "OpenID Connect" } as const;
const DESCRIPTIONS = {
  microsoft: "Sign in with work accounts from your Microsoft tenant. Register an app in Entra ID and add the redirect URL below.",
  oidc: "Any identity provider that speaks OpenID Connect: Okta, Auth0, Keycloak, Google Workspace, ID-porten …",
} as const;

async function saveProvider(p: Provider) {
  const f = forms[p.id]!;
  await api(`/api/settings/sign-in/${p.id}`, { method: "PATCH", body: { ...f, clientSecret: f.clientSecret || undefined } });
  await refresh();
  toast.success(`${TITLES[p.id]} saved`);
}
async function setEnabled(p: Provider, enabled: boolean) {
  await api(`/api/settings/sign-in/${p.id}`, { method: "PATCH", body: { enabled } }).catch(() => undefined);
  await refresh();
}
async function setPasswordLogin(on: boolean) {
  await api("/api/settings", { method: "PATCH", body: { passwordLogin: on } }).catch(() => undefined);
  await refresh();
}
async function setSecondStep(on: boolean) {
  await api("/api/settings", { method: "PATCH", body: { twoFactorRequired: on } }).catch(() => undefined);
  await refresh();
}
const ownFirst = computed(() => !!data.value?.passwordLogin && !data.value.twoFactorRequired && !data.value.mayRequireSecondStep);
async function setPasskeyLogin(on: boolean) {
  await api("/api/settings", { method: "PATCH", body: { passkeyLogin: on } }).catch(() => undefined);
  await refresh();
}
const passkeyHint = computed(() => {
  const d = data.value;
  if (!d) return "";
  if (!d.passkeysReady) return "Set NUXT_PUBLIC_ORIGIN to the app's public https address first.";
  const people = d.passkeyPeople === 1 ? "1 person has" : d.passkeyPeople ? `${d.passkeyPeople} people have` : "Nobody has";
  if (d.passkeyLogin) return `${people} a passkey. Add yours under Your account.`;
  return d.passkeyPeople ? `${people} a passkey. They are kept and work again when you turn this on.` : "";
});
async function copy(text: string) {
  await navigator.clipboard.writeText(text);
  toast.success("Copied");
}
</script>

<template>
  <AppPage title="Sign-in" description="How people sign in. AI agents use API keys instead, under Agents and API keys. Settings from environment variables take precedence and can't be changed here.">

    <SettingsSection title="Email and password" description="For accounts with a password, such as external consultants who aren't in your directory.">
      <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
        <p class="text-sm text-ink">{{ data?.passwordLogin ? "Allowed" : "Turned off" }}</p>
        <Switch :model-value="!!data?.passwordLogin" size="md" aria-label="Allow passwords" @update:model-value="setPasswordLogin" />
      </div>
    </SettingsSection>

    <SettingsSection title="Two-factor authentication" description="A code from an authenticator app, in addition to the password. It isn't used with passkeys, Microsoft or single sign-on.">
      <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
        <div>
          <p class="text-sm text-ink">{{ data?.twoFactorRequired ? "Required for everyone who signs in with a password" : "Optional" }}</p>
          <p v-if="data && !data.passwordLogin" class="text-xs text-muted">Password sign-in is turned off, so this has no effect.</p>
          <p v-else-if="data" class="text-xs text-muted">{{ data.secondStepPeople }} of {{ plural(data.passwordPeople, "person", "people") }} with a password {{ data.secondStepPeople === 1 ? "has" : "have" }} one.</p>
          <p v-if="ownFirst" class="mt-1 text-xs text-ink-2">Set up yours first, under <NuxtLink to="/settings/account" class="font-medium sk-link">Your account</NuxtLink>. This proves that codes work on this server, so you can't lock everyone out.</p>
        </div>
        <Switch :model-value="!!data?.twoFactorRequired" :disabled="ownFirst" size="md" aria-label="Require two-factor authentication" @update:model-value="setSecondStep" />
      </div>
      <ul class="flex list-disc flex-col gap-1.5 pl-4 text-xs text-muted marker:text-faint">
        <li>Turning this on doesn't sign anyone out. People who haven't set it up have to do so the next time they sign in with their password.</li>
        <li>Until then, anyone who knows their password could set it up instead of them, so ask people to do it soon. You can see who has set it up under People.</li>
        <li>A code doesn't stop a fake sign-in page that asks for it right after the password. A passkey does.</li>
        <li>If someone loses both the phone and the recovery codes, remove their two-factor authentication under People.</li>
      </ul>
    </SettingsSection>

    <SettingsSection title="Passkeys" description="Sign in with a fingerprint, face, screen lock or security key. Each person adds their own.">
      <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
        <div>
          <p class="text-sm text-ink">{{ data?.passkeyLogin ? "Allowed" : "Turned off" }}</p>
          <p v-if="passkeyHint" class="text-xs text-muted">{{ passkeyHint }}</p>
        </div>
        <Switch :model-value="!!data?.passkeyLogin" :disabled="!data?.passkeysReady" size="md" aria-label="Allow passkeys" @update:model-value="setPasskeyLogin" />
      </div>
    </SettingsSection>

    <SettingsSection v-for="p in data?.providers ?? []" :key="p.id" :title="TITLES[p.id]" :description="DESCRIPTIONS[p.id]">
      <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
        <div>
          <p class="text-sm text-ink">{{ p.enabled ? "On" : "Off" }}</p>
          <p class="text-xs text-muted">{{ p.fromEnv ? "Configured by the server environment." : p.ready ? "Ready to use." : "Fill in the details below first." }}</p>
        </div>
        <Switch :model-value="p.enabled" :disabled="p.fromEnv || !p.ready" size="md" :aria-label="TITLES[p.id]" @update:model-value="(v: boolean) => setEnabled(p, v)" />
      </div>

      <Field label="Redirect URL" help="Register this in your identity provider.">
        <div class="flex items-center gap-1">
          <code class="sk-input flex min-w-0 flex-1 items-center truncate font-mono text-xs">{{ p.callbackUrl }}</code>
          <Button variant="ghost" size="sm" square icon="copy" aria-label="Copy" @click="copy(p.callbackUrl)" />
        </div>
      </Field>

      <form v-if="forms[p.id]" class="flex flex-col gap-4" @submit.prevent="saveProvider(p)">
        <fieldset :disabled="p.fromEnv" class="grid items-start gap-4 disabled:opacity-70 @lg/fields:grid-cols-2">
          <TextField v-if="p.id === 'oidc'" v-model="forms[p.id]!.label" label="Button text" placeholder="Single sign-on" />
          <TextField v-if="p.id === 'microsoft'" v-model="forms[p.id]!.tenant" label="Tenant ID" autocomplete="off" help="The directory (tenant) ID, or your domain." />
          <TextField v-else v-model="forms[p.id]!.issuer" label="Issuer URL" autocomplete="off" placeholder="https://login.example.com" />
          <TextField v-model="forms[p.id]!.clientId" label="Client ID" autocomplete="off" />
          <TextField v-model="forms[p.id]!.clientSecret" label="Client secret" type="password" autocomplete="new-password" :placeholder="p.secretHint ? `Stored (${p.secretHint}). Type to replace.` : ''" />
          <TextField v-if="p.id === 'oidc'" v-model="forms[p.id]!.scopes" label="Extra scopes" placeholder="openid email profile are always requested" />
        </fieldset>
        <Switch v-model="forms[p.id]!.autoProvision" label="Create accounts on first sign-in" help="Otherwise only people already added under People can sign in." />
        <div v-if="forms[p.id]!.autoProvision" class="grid items-start gap-4 @lg/fields:grid-cols-2">
          <Select v-model="forms[p.id]!.defaultRoleKey" label="Role for new accounts" :options="(data?.roles ?? []).filter((r) => r.key !== 'agent').map((r) => ({ label: r.name, value: r.key }))" help="Choose a role with little access, such as System owner or Viewer. Change it for testers under People." />
          <TextField v-model="forms[p.id]!.allowedDomains" label="Allowed email domains" placeholder="example.com, example.no" help="Leave empty to allow any account the provider accepts." />
        </div>
        <Switch v-model="forms[p.id]!.groupSync" label="Sync groups" :help="p.id === 'microsoft' ? 'Updates the members of groups linked to Entra ID under Settings → Groups each time somebody signs in. The User.Read permission that sign-in already uses is enough.' : 'Updates the members of groups linked to this provider under Settings → Groups each time somebody signs in.'" />
        <TextField v-if="p.id === 'oidc' && forms[p.id]!.groupSync" v-model="forms[p.id]!.groupsClaim" label="Groups claim" placeholder="groups" autocomplete="off" input-class="font-mono text-xs" help="The name of the claim, or the path to it, like realm_access.roles. Some providers only send it when you request an extra scope." />
        <div class="flex justify-end">
          <Button type="submit" variant="primary">Save</Button>
        </div>
      </form>
    </SettingsSection>
  </AppPage>
</template>
