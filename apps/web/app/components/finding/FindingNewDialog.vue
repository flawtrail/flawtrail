<script setup lang="ts">
import { PROOF_MAX, SEVERITIES, SEVERITY_META, markdownToBlocks } from "@flawtrail/core";
import { Button, Checkbox, Dialog, Select, TextArea, TextField, type SelectOption } from "@flawtrail/ui";

// A finding from anywhere, also by someone who doesn't know where it belongs.
// With an engagement it is a draft there at once; without one it waits in the
// shared inbox until somebody gives it one.

const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ reported: [id: string] }>();
const { data: ws, load } = useWorkspace();

interface Engagement { id: string; code: string; title: string; systems: { id: string }[] }
const engagements = ref<Engagement[]>([]);
const title = ref("");
const severity = ref<string>("medium");
const engagementId = ref("inbox");
const systemId = ref("none");
const earlierId = ref<string | null>(null);
const summary = ref("");
const affected = ref("");
const hint = ref("");
const proof = ref<ProofItem[]>([]);
const pasted = ref("");
const shortenSecrets = ref(true);
const saving = ref(false);
const error = ref("");
const box = ref<{ flush: () => boolean; pasteFiles: (e: ClipboardEvent) => void } | null>(null);

watch(open, async (o) => {
  if (!o) return;
  error.value = "";
  // What was typed is still here after closing it by accident.
  const [r] = await Promise.all([$fetch<{ items: Engagement[] }>("/api/engagements", { query: { for: "writing" } }).catch(() => null), load().catch(() => null)]);
  if (!r) return void (error.value = "Couldn't load your engagements. Close this and try again.");
  engagements.value = r.items;
  if (!r.items.some((e) => e.id === engagementId.value)) engagementId.value = "inbox";
});

const toInbox = computed(() => engagementId.value === "inbox");
const engagement = computed(() => engagements.value.find((e) => e.id === engagementId.value));
const sevOptions = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label }));
const engagementOptions = computed<SelectOption[]>(() => [{ value: "inbox", label: "Not sure (send to inbox)", icon: "inbox" }, ...engagements.value.map((e) => ({ value: e.id, label: `${e.code}  ${e.title}` }))]);
const systemOptions = computed<SelectOption[]>(() => {
  const inIt = (id: string) => !engagement.value || engagement.value.systems.some((s) => s.id === id);
  return [{ value: "none", label: toInbox.value ? "Not sure" : "No system" }, ...(ws.value?.systems ?? []).filter((s) => inIt(s.id)).map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))];
});
watch(systemOptions, (list) => {
  if (!list.some((s) => s.value === systemId.value)) systemId.value = "none";
});

const lines = computed(() => [...new Set(affected.value.split("\n").map((l) => l.trim()).filter(Boolean))]);
async function create() {
  if (saving.value || !title.value.trim() || (box.value && !box.value.flush())) return;
  await nextTick();
  saving.value = true;
  error.value = "";
  try {
    const evidence = [];
    for (const p of proof.value) evidence.push(await proofToEvidence(p, { shortenSecrets: shortenSecrets.value }));
    const blocks = markdownToBlocks(summary.value);
    const body = {
      title: title.value,
      severity: severity.value,
      systemId: systemId.value === "none" ? null : systemId.value,
      description: blocks.length ? { type: "doc", content: blocks } : null,
      affected: lines.value,
      evidence,
    };
    if (toInbox.value) {
      const { id } = await api<{ id: string }>("/api/inbox", { method: "POST", quiet: true, body: { ...body, hint: hint.value } });
      finish();
      toast.success("Sent to the inbox", { description: "The team will triage it and move it to the right engagement. You can track it in the inbox.", action: { label: "Open", onClick: () => navigateTo(`/inbox?item=${id}`) } });
      emit("reported", id);
    } else {
      const r = await api<{ id: string; number: number }>(`/api/engagements/${engagementId.value}/findings`, { method: "POST", quiet: true, body: { ...body, earlierId: earlierId.value ?? undefined } });
      const to = `/engagements/${engagementId.value}/findings/${r.id}`;
      finish();
      toast.success(`Created F-${String(r.number).padStart(2, "0")}`);
      await navigateTo(to);
    }
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function finish() {
  open.value = false;
  forgetProof(proof.value);
  proof.value = [];
  title.value = summary.value = affected.value = hint.value = pasted.value = "";
  severity.value = "medium";
  engagementId.value = "inbox";
  systemId.value = "none";
  earlierId.value = null;
}
onBeforeUnmount(() => forgetProof(proof.value));
</script>

<template>
  <Dialog v-model:open="open" title="New finding" description="If you don't know the engagement, the finding goes to the inbox for triage." size="lg">
    <form id="new-finding" class="flex flex-col gap-4" @submit.prevent="create" @paste="box?.pasteFiles($event)" @keydown.ctrl.enter.prevent="create" @keydown.meta.enter.prevent="create">
      <TextField v-model="title" label="Title" placeholder="e.g. Admin login open to the internet" autofocus required />
      <div class="grid gap-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)]">
        <Select v-model="severity" label="Severity" :options="sevOptions" />
        <Select v-model="engagementId" label="Engagement" :options="engagementOptions" />
        <Select v-model="systemId" label="System" :options="systemOptions" />
      </div>
      <FindingEarlierPick v-if="!toInbox" v-model="earlierId" :engagement-id="engagementId" :title="title" :system-id="systemId === 'none' ? null : systemId" />
      <TextField v-if="toInbox" v-model="hint" label="Where could this belong? (optional)" placeholder="e.g. Linked from the customer portal. The certificate says Payments." />
      <TextArea v-model="summary" label="What did you find?" :rows="4" placeholder="What is wrong, how you found it and what an attacker could do" />
      <TextArea v-model="affected" label="Affected targets, one per line" :rows="2" mono placeholder="https://admin.example.com/login" />
      <FindingProofBox ref="box" v-model="proof" v-model:text="pasted" label="Evidence" :max-images="PROOF_MAX" @error="error = $event" />
      <Checkbox v-if="pasted.trim() || proof.some((p) => p.kind === 'http' || p.kind === 'text')" v-model="shortenSecrets" label="Shorten passwords, tokens and cookies in the evidence" />
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button type="submit" form="new-finding" variant="primary" :icon="toInbox ? 'send' : undefined" :loading="saving" :disabled="!title.trim()">{{ toInbox ? "Send to the inbox" : "Create finding" }}</Button>
    </template>
  </Dialog>
</template>
