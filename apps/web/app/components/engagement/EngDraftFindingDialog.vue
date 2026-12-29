<script setup lang="ts">
import { EVIDENCE_META, NARRATIVE_FIELDS, PROOF_IMAGES_MAX, SEVERITIES, SEVERITY_META, cweLabel, owaspName, scoreCvss, type FindingDraft } from "@flawtrail/core";
import { Button, Checkbox, Dialog, Icon, Select, Spinner, TextArea, TextField } from "@flawtrail/ui";

// A finding from proof: the tester says what they found and drops in
// requests, tool output and screenshots; the assistant writes it up. Nothing
// is saved until the tester has read the draft and creates the finding, with
// the proof attached as evidence. Closing the dialog keeps what is in it.

const props = defineProps<{ engagementId: string; systems: { id: string; key: string; name: string }[]; lang: string; notice: string }>();
const open = defineModel<boolean>("open", { default: false });
const { refresh } = useEngagement();

const step = ref<"compose" | "writing" | "review">("compose");
const summary = ref("");
const pasted = ref("");
const proof = ref<ProofItem[]>([]);
const systemId = ref(props.systems.length === 1 ? props.systems[0]!.id : "none");
const systemOptions = computed(() => [{ value: "none", label: "No system" }, ...props.systems.map((s) => ({ value: s.id, label: `${s.key}  ${s.name}` }))]);
const error = ref("");
const status = ref("");
const saving = ref(false);
const draft = ref<FindingDraft | null>(null);
/** The proof the draft was made from, in the order its captions are in. */
const used = shallowRef<ProofItem[]>([]);
const shortenSecrets = ref(true);
let abort: AbortController | null = null;

const ready = computed(() => !!summary.value.trim() || !!pasted.value.trim() || proof.value.some((p) => p.kind !== "file" || p.body));

const box = ref<{ flush: () => boolean; pasteFiles: (e: ClipboardEvent) => void } | null>(null);

// ── Draft ──
async function write() {
  // Trying again from the review there is no box, and nothing waiting in it.
  if (!ready.value || (box.value && !box.value.flush())) return;
  await nextTick();
  abort?.abort();
  const run = (abort = new AbortController());
  error.value = "";
  status.value = "Sending the evidence";
  step.value = "writing";
  used.value = [...proof.value];
  try {
    const body = {
      summary: summary.value,
      systemId: systemId.value === "none" ? null : systemId.value,
      proof: await Promise.all(used.value.map(async (p) => ({ kind: p.kind, name: p.name, request: p.request, response: p.response, body: p.body, image: p.kind === "image" ? await imageForAi(p.file!) : "" }))),
    };
    let result: FindingDraft | null = null;
    for await (const e of postEvents(`/api/engagements/${props.engagementId}/findings/draft`, body, run.signal)) {
      if (e.type === "status") status.value = String(e.data.text);
      else if (e.type === "done") result = e.data.draft as FindingDraft;
    }
    if (run.signal.aborted) return;
    if (!result) throw new Error("The connection was lost before the draft was finished. Try again.");
    draft.value = result;
    step.value = "review";
  } catch (e) {
    if (run.signal.aborted) return;
    error.value = (e as Error).message;
    step.value = "compose";
  }
}
function stop() {
  abort?.abort();
  step.value = "compose";
}

// ── Review ──
const cvss = computed(() => scoreCvss(draft.value?.cvssVector));
const sevOptions = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label }));
async function create() {
  const d = draft.value;
  if (!d || saving.value || !d.title.trim()) return;
  saving.value = true;
  error.value = "";
  try {
    const evidence = [];
    for (const [i, p] of used.value.entries()) evidence.push(await proofToEvidence(p, { caption: d.captions[i], shortenSecrets: shortenSecrets.value }));
    const { title, severity, affected, cvssVector, cwe, owasp, references, description, impact, steps, recommendation, checks } = d;
    const r = await api<{ id: string; number: number }>(`/api/engagements/${props.engagementId}/findings`, {
      method: "POST",
      quiet: true,
      body: { title, severity, affected, systemId: systemId.value === "none" ? null : systemId.value, draft: { cvssVector, cwe, owasp, references, description, impact, steps, recommendation, checks }, evidence },
    });
    open.value = false;
    reset();
    void refresh();
    toast.success(`Created F-${String(r.number).padStart(2, "0")}`);
    await navigateTo(`/engagements/${props.engagementId}/findings/${r.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
function reset() {
  forgetProof(proof.value);
  proof.value = [];
  used.value = [];
  summary.value = "";
  pasted.value = "";
  draft.value = null;
  error.value = "";
  step.value = "compose";
}
watch(open, (o) => !o && step.value === "writing" && stop());
onBeforeUnmount(() => {
  abort?.abort();
  forgetProof(proof.value);
});
</script>

<template>
  <Dialog
    v-model:open="open"
    size="lg"
    :title="step === 'review' ? 'Review the draft' : 'Draft a finding with AI'"
    :description="step === 'review' ? 'Nothing is saved yet. You can edit everything once the finding is created.' : 'Describe what you found and add evidence. You review the draft before anything is saved.'"
  >
    <form v-if="step === 'compose'" id="draft-finding" class="flex flex-col gap-4" @submit.prevent="write" @paste="box?.pasteFiles($event)" @keydown.ctrl.enter.prevent="write" @keydown.meta.enter.prevent="write">
      <TextArea v-model="summary" label="What did you find?" :rows="3" autofocus placeholder="In a sentence or two, e.g. The refund endpoint never checks whose payment it is. With merchant A's key I refunded merchant B's payment." />

      <FindingProofBox ref="box" v-model="proof" v-model:text="pasted" label="Evidence" :max-images="PROOF_IMAGES_MAX" unread-note="Attached as evidence. The assistant can't read it." @error="error = $event" />

      <Select v-if="systems.length" v-model="systemId" label="System" :options="systemOptions" />
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <p class="text-xs text-muted">
        This is sent to your organisation's AI provider. Passwords, tokens and cookies that are recognised in text are shortened first. Screenshots are sent unchanged, so crop out anything confidential. Only the start of a text file is sent.
        <template v-if="notice">{{ notice }}</template>
      </p>
    </form>

    <div v-else-if="step === 'writing'" class="flex min-h-48 flex-col items-center justify-center gap-3" role="status">
      <Spinner :size="20" />
      <p class="text-sm text-ink-2">{{ status }}</p>
    </div>

    <div v-else-if="draft" class="flex flex-col gap-5">
      <TextField v-model="draft.title" label="Title" required />
      <div class="grid gap-3 sm:grid-cols-2">
        <Select v-model="draft.severity" label="Severity" :options="sevOptions" />
        <Select v-if="systems.length" v-model="systemId" label="System" :options="systemOptions" />
      </div>
      <section v-if="draft.checks.length" class="rounded-md border border-line bg-sunken px-4 py-3" aria-labelledby="draft-checks">
        <h3 id="draft-checks" class="flex items-center gap-1.5 text-sm font-medium text-ink"><Icon name="circle-alert" :size="14" class="text-warning" />Check these</h3>
        <ul class="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-sm text-ink-2">
          <li v-for="c in draft.checks" :key="c">{{ c }}</li>
        </ul>
        <p class="mt-2 text-xs text-muted">Kept as an internal comment on the finding.</p>
      </section>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <template v-if="cvss"><dt class="text-muted">CVSS</dt><dd class="min-w-0 text-ink">{{ cvss.score.toFixed(1) }} <span class="font-mono text-xs text-muted [overflow-wrap:anywhere]">{{ cvss.vector }}</span></dd></template>
        <template v-if="draft.cwe"><dt class="text-muted">Weakness</dt><dd class="min-w-0 text-ink">{{ cweLabel(draft.cwe) }}</dd></template>
        <template v-if="draft.owasp"><dt class="text-muted">OWASP</dt><dd class="min-w-0 text-ink">{{ draft.owasp }} {{ owaspName(draft.owasp) }}</dd></template>
        <template v-if="draft.affected.length"><dt class="text-muted">Affected</dt><dd class="min-w-0"><span v-for="a in draft.affected" :key="a" class="block font-mono text-xs leading-5 text-ink [overflow-wrap:anywhere]">{{ a }}</span></dd></template>
      </dl>
      <LazyFindingNarrativeField v-for="f in NARRATIVE_FIELDS" :key="f.key" :field="f" :doc="draft[f.key]" :lang="lang" empty-text="Not written." />
      <section v-if="used.length" class="flex flex-col gap-2" aria-labelledby="draft-evidence">
        <h3 id="draft-evidence" class="text-[0.8125rem] font-semibold text-ink">Evidence</h3>
        <ul class="divide-y divide-line rounded-md border border-line">
          <li v-for="(p, i) in used" :key="p.id" class="flex items-center gap-2.5 px-3 py-2 text-sm text-ink">
            <Icon :name="EVIDENCE_META[p.kind].icon" :size="15" class="shrink-0 text-muted" />
            <span class="min-w-0 flex-1">{{ draft.captions[i] || proofLabel(p) }}</span>
          </li>
        </ul>
        <Checkbox v-if="used.some((p) => p.kind === 'http' || p.kind === 'text')" v-model="shortenSecrets" label="Shorten passwords, tokens and cookies in the evidence too" />
      </section>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </div>

    <template #footer>
      <template v-if="step === 'compose'">
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button type="submit" form="draft-finding" variant="primary" icon="sparkles" :disabled="!ready">Write draft</Button>
      </template>
      <Button v-else-if="step === 'writing'" variant="secondary" icon="square" @click="stop">Stop</Button>
      <template v-else>
        <Button variant="ghost" :disabled="saving" @click="step = 'compose'">Back</Button>
        <Button variant="ghost" icon="refresh-cw" :disabled="saving" @click="write">Try again</Button>
        <Button variant="primary" :loading="saving" :disabled="!draft?.title.trim()" @click="create">Create finding</Button>
      </template>
    </template>
  </Dialog>
</template>
