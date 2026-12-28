<script setup lang="ts">
useHead({ title: "AI assistant" });

interface AiSettings {
  enabled: boolean;
  provider: "anthropic" | "openai" | "azure";
  model: string;
  baseUrl: string;
  keySet: boolean;
  keyHint: string;
  keyFromEnv: boolean;
  azureDeployment: string;
  azureApiVersion: string;
  sendContext: boolean;
  blockedLabels: string[];
  notice: string;
  configured: boolean;
  labels: { key: string; name: string }[];
}
const { data, refresh } = await useFetch<AiSettings>("/api/settings/ai");
const form = reactive({ provider: "anthropic" as AiSettings["provider"], model: "", baseUrl: "", apiKey: "", azureDeployment: "", azureApiVersion: "", sendContext: true, blockedLabels: [] as string[], notice: "" });
function reset() {
  if (!data.value) return;
  const d = data.value;
  Object.assign(form, { provider: d.provider, model: d.model, baseUrl: d.baseUrl, apiKey: "", azureDeployment: d.azureDeployment, azureApiVersion: d.azureApiVersion, sendContext: d.sendContext, blockedLabels: [...d.blockedLabels], notice: d.notice });
}
watch(data, reset, { immediate: true });

const PROVIDERS = [
  { label: "Anthropic", value: "anthropic" },
  { label: "OpenAI API", value: "openai" },
  { label: "Azure OpenAI", value: "azure" },
] as const;
const modelHint = computed(() =>
  form.provider === "anthropic" ? "Leave empty for claude-opus-5-5." : form.provider === "openai" ? "For example gpt-5 or the model name your private server exposes." : "Optional. The deployment decides the model.",
);
const baseUrlHint = computed(() =>
  form.provider === "azure" ? "Your resource endpoint, like https://name.openai.azure.com" : form.provider === "openai" ? "Leave empty for OpenAI, or point at a private server with an OpenAI-compatible API (vLLM, Ollama, LM Studio …)." : "Leave empty unless you route through a gateway.",
);

const { refresh: refreshMe } = useMe();
const dirty = computed(() => {
  const d = data.value;
  return !!d && (!!form.apiKey || (["provider", "model", "baseUrl", "azureDeployment", "azureApiVersion", "sendContext", "notice"] as const).some((k) => form[k] !== d[k]) || [...form.blockedLabels].sort().join() !== [...d.blockedLabels].sort().join());
});
const saving = ref(false);
async function save() {
  saving.value = true;
  try {
    await api("/api/settings/ai", {
      method: "PATCH",
      body: { ...form, apiKey: form.apiKey ? form.apiKey : undefined },
    });
    await refresh();
    toast.success("AI settings saved");
  } finally {
    saving.value = false;
  }
}
async function removeKey() {
  await api("/api/settings/ai", { method: "PATCH", body: { apiKey: "", enabled: false } });
  await refresh();
  toast.success("Key removed");
}
async function setEnabled(on: boolean) {
  await api("/api/settings/ai", { method: "PATCH", body: { enabled: on } }).catch(() => undefined);
  await Promise.all([refresh(), refreshMe()]);
  if (data.value?.enabled === on) toast.success(on ? "The assistant is on" : "The assistant is off");
}
const testing = ref(false);
async function test() {
  testing.value = true;
  try {
    const r = await api<{ ok: boolean; ms: number; reply?: string; error?: string }>("/api/settings/ai-test", { method: "POST" });
    if (r.ok) toast.success("The provider answered", { description: `In ${(r.ms / 1000).toFixed(1)} s.` });
    else toast.error("The provider didn't answer", { description: r.error });
  } finally {
    testing.value = false;
  }
}
function toggleLabel(key: string, on: boolean) {
  form.blockedLabels = on ? [...new Set([...form.blockedLabels, key])] : form.blockedLabels.filter((k) => k !== key);
}
</script>

<template>
  <AppPage title="AI assistant" description="Testers can ask the assistant to tighten wording, explain a finding for non-specialists, draft impact and recommendations, suggest a score and a CWE, and draft the executive summary. Every suggestion is shown first and can be undone. AI agents that test are set up under Agents and API keys.">

    <SettingsSection title="Status" description="Turn the assistant on for everyone whose role allows it.">
      <div class="flex items-center justify-between gap-4 rounded-sm border border-line px-4 py-3">
        <div>
          <p class="text-sm font-medium text-ink">{{ data?.enabled ? "On" : "Off" }}</p>
          <p class="text-xs text-muted">{{ data?.configured ? "The provider is set up." : "Add a provider below first." }}</p>
        </div>
        <Switch :model-value="!!data?.enabled" :disabled="!data?.configured" size="md" @update:model-value="setEnabled" />
      </div>
    </SettingsSection>

    <form @submit.prevent="save">
      <SettingsSection title="Provider" description="Use Anthropic, any service with an OpenAI-compatible API (including models you host yourself) or Azure OpenAI in your own tenant.">
        <Segmented v-model="form.provider" :options="[...PROVIDERS]" full />
        <TextField v-model="form.baseUrl" autocomplete="off" :label="form.provider === 'azure' ? 'Endpoint' : 'Base URL'" :help="baseUrlHint" placeholder="https://" />
        <div v-if="form.provider === 'azure'" class="grid grid-cols-2 gap-4">
          <TextField v-model="form.azureDeployment" label="Deployment" />
          <TextField v-model="form.azureApiVersion" label="API version" />
        </div>
        <TextField v-model="form.model" label="Model" autocomplete="off" :help="modelHint" :placeholder="form.provider === 'anthropic' ? 'claude-opus-5-5' : ''" />
        <div class="flex items-start gap-2">
          <TextField
            v-model="form.apiKey"
            type="password"
            autocomplete="new-password"
            label="API key"
            class="flex-1"
            :placeholder="data?.keySet ? `Stored (${data.keyHint}). Type to replace.` : data?.keyFromEnv ? 'Read from the server environment' : ''"
            help="Stored encrypted. It is never shown again."
          />
          <Button v-if="data?.keySet" variant="ghost" class="mt-6.5" @click="removeKey">Remove</Button>
        </div>
      </SettingsSection>

      <SettingsSection title="Privacy" description="What leaves your organisation. Text is sent only when someone asks the assistant for help, and the audit log records that it happened, never the text. Findings can describe live vulnerabilities: choose a provider your security policy allows.">
        <Switch v-model="form.sendContext" label="Send the finding or report for context" help="Gives drafts the facts they need (title, severity, affected hosts, the other parts). When off, only what somebody asks about is sent: the selected text, the proof of a draft, or the finding they want facts for." />
        <Field v-if="data?.labels.length" label="Never send engagements labelled" help="Their findings and reports never reach the provider.">
          <div class="flex flex-col gap-2">
            <Checkbox v-for="l in data.labels" :key="l.key" :model-value="form.blockedLabels.includes(l.key)" :label="l.name" @update:model-value="(v: boolean) => toggleLabel(l.key, v)" />
          </div>
        </Field>
        <TextArea v-model="form.notice" label="Notice for testers" :rows="2" placeholder="e.g. Text is processed by Azure OpenAI in Norway East and isn't stored." help="Shown in the assistant panel." />
      </SettingsSection>

      <SaveBar :dirty="dirty" :saving="saving">
        <Button variant="secondary" :disabled="!data?.configured || dirty" :loading="testing" @click="test">Test connection</Button>
        <p v-if="dirty" class="text-xs text-muted">Save first: a test uses the saved settings.</p>
      </SaveBar>
    </form>
  </AppPage>
</template>
