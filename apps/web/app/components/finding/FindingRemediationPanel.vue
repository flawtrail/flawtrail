<script setup lang="ts">
import { DatePicker, Button, Checkbox, Dialog, Icon, Segmented, TextArea } from "@flawtrail/ui";
import { OWN_CUSTOMER } from "~/utils/customers";
import type { FindingDetail } from "~/utils/finding-types";
import type { Party } from "~/utils/parties";

// After release: the owners fix it (or accept the risk), the testers verify.
// Owners set who fixes it, the ticket and the status, ask for a retest and
// accept risk; testers record retests and false positives.

const props = defineProps<{ finding: FindingDetail }>();
const emit = defineEmits<{ changed: [] }>();

const f = computed(() => props.finding);
const a = computed(() => props.finding.access);
const { data: ws, load } = useWorkspace();
const { load: loadWaiting } = useWaiting();
function changed() {
  emit("changed");
  void loadWaiting();
}
onMounted(() => void load().catch(() => null));

const status = computed(() => f.value.status ?? "open");
const finished = computed(() => status.value === "resolved" || status.value === "false_positive");
const pending = computed(() => f.value.retests.find((r) => r.result === "pending") ?? null);
const retestEvidence = computed(() => f.value.evidence.filter((e) => e.retestId));
const busy = ref(false);

async function remediation(body: Record<string, unknown>, done?: string) {
  busy.value = true;
  try {
    await api(`/api/findings/${f.value.id}/remediation`, { method: "POST", body });
    if (done) toast.success(done);
    changed();
  } finally {
    busy.value = false;
  }
}
function setStatus(s: string) {
  if (s !== status.value) void remediation({ status: s }, s === "in_progress" ? "Marked as in progress." : "Marked as open.");
}
const setFixer = (p: Party, on: boolean) => remediation({ fixers: { [on ? "add" : "remove"]: [{ kind: p.kind, id: p.id }] } }, on ? `Assigned to ${p.name}.` : `Unassigned ${p.name}.`);
const ticket = ref(f.value.ticket);
watch(() => f.value.ticket, (t) => (ticket.value = t));
function saveTicket() {
  if (ticket.value.trim() !== f.value.ticket) void remediation({ ticket: ticket.value.trim() }, "Ticket saved.");
}
const ticketIsLink = computed(() => /^https?:\/\//i.test(f.value.ticket));

// ── Dialogs ─────────────────────────────────────────────────────────
const dialog = ref<"retest" | "risk" | "result" | "false_positive" | null>(null);
/** The one that is open, or was until now: it isn't seen empty while it fades out. */
const last = computed<typeof dialog.value>((was) => dialog.value ?? was ?? null);
const note = ref("");
const result = ref<"passed" | "failed">("passed");
const until = ref("");
const maxDays = computed(() => ws.value?.riskAcceptanceMaxDays ?? 365);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const minUntil = computed(() => isoDay(new Date(Date.now() + 86_400_000)));
const maxUntil = computed(() => isoDay(new Date(Date.now() + maxDays.value * 86_400_000)));

function openDialog(d: NonNullable<typeof dialog.value>) {
  note.value = "";
  result.value = "passed";
  clearProof();
  until.value = isoDay(new Date(Date.now() + Math.min(90, maxDays.value) * 86_400_000));
  dialog.value = d;
}

// Proof of a retest is saved together with its result.
const proof = ref<ProofItem[]>([]);
const proofText = ref("");
const proofError = ref("");
const shortenSecrets = ref(true);
const internal = ref(false);
const box = ref<{ flush: () => boolean; pasteFiles: (e: ClipboardEvent) => void } | null>(null);
function clearProof() {
  forgetProof(proof.value);
  proof.value = [];
  proofText.value = "";
  proofError.value = "";
  shortenSecrets.value = true;
  internal.value = false;
}
onBeforeUnmount(() => forgetProof(proof.value));

const dialogOpen = computed({ get: () => !!dialog.value, set: (v) => !v && (dialog.value = null) });

async function submit() {
  const id = f.value.id;
  if (!dialog.value || busy.value || (box.value && !box.value.flush())) return;
  await nextTick();
  busy.value = true;
  try {
    if (dialog.value === "retest") {
      await api(`/api/findings/${id}/retests`, { method: "POST", body: { note: note.value.trim() } });
      toast.success("Retest requested. The testers will verify the fix.");
    } else if (dialog.value === "risk") {
      await api(`/api/findings/${id}/risk`, { method: "POST", body: { reason: note.value.trim(), until: until.value } });
      toast.success("Risk accepted.");
    } else if (dialog.value === "result") {
      const request = pending.value;
      const evidence = [];
      try {
        proofError.value = "";
        for (const p of proof.value) evidence.push(await proofToEvidence(p, { shortenSecrets: shortenSecrets.value, internal: internal.value }));
      } catch (e) {
        proofError.value = (e as Error).message;
        return;
      }
      await api(request ? `/api/retests/${request.id}/result` : `/api/findings/${id}/retests`, { method: "POST", body: { result: result.value, note: note.value.trim(), evidence } });
      toast.success(result.value === "passed" ? "Fix verified. The finding is resolved." : "Retest recorded. The finding is open again.");
    } else if (dialog.value === "false_positive") {
      await api(`/api/findings/${id}/false-positive`, { method: "POST", body: { reason: note.value.trim() } });
      toast.success("Marked as a false positive.");
    }
    dialog.value = null;
    changed();
  } finally {
    busy.value = false;
  }
}
const dialogValid = computed(() => {
  const n = note.value.trim();
  if (dialog.value === "risk") return n.length >= 10 && !!until.value && until.value >= minUntil.value && until.value <= maxUntil.value;
  if (dialog.value === "result") return result.value === "passed" || n.length > 0;
  if (dialog.value === "false_positive") return n.length >= 5;
  return true;
});
const TITLES = {
  retest: { title: "Request a retest", description: "Describe what you changed. A tester then verifies the fix. If it works, the finding is resolved.", action: "Request retest" },
  risk: { title: "Accept risk", description: "The finding is marked as accepted until the date you choose. Then it reopens.", action: "Accept risk" },
  result: { title: "Record retest result", description: "Is the vulnerability fixed? Add evidence if you have it.", action: "Save result" },
  false_positive: { title: "Mark as false positive", description: "This closes the finding. Explain why, for the owners and the next tester.", action: "Mark as false positive" },
} as const;

async function withdrawRisk() {
  await api(`/api/findings/${f.value.id}/risk`, { method: "DELETE" });
  toast.success("Risk acceptance withdrawn. The finding is open again.");
  changed();
}
async function cancelRetest() {
  if (!pending.value) return;
  await api(`/api/retests/${pending.value.id}`, { method: "DELETE" });
  toast.success("Retest request cancelled.");
  changed();
}
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="Remediation">
    <dl class="flex flex-col gap-0.5">
      <div class="sk-fact">
        <dt>Status</dt>
        <dd class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <RemediationBadge :status="status" />
          <span v-if="f.statusChangedAt" class="text-xs text-faint" :title="fullDate(f.statusChangedAt)">{{ timeAgo(f.statusChangedAt) }}</span>
        </dd>
      </div>
      <div v-if="a.canRemediate && (status === 'open' || status === 'in_progress')" class="sk-fact">
        <dt class="sr-only">Change status</dt>
        <dd class="col-start-2">
          <Segmented :model-value="status" size="xs" aria-label="Remediation status" :options="[{ label: 'Open', value: 'open' }, { label: 'In progress', value: 'in_progress' }]" @update:model-value="(v) => v && setStatus(v)" />
        </dd>
      </div>
      <div class="sk-fact">
        <dt>Due date</dt>
        <dd class="flex flex-wrap items-center gap-x-2">
          <template v-if="f.dueAt">
            <span class="text-sm text-ink-2">{{ formatDate(f.dueAt, { day: "numeric", month: "short", year: "numeric" }) }}</span>
            <DueDate :due-at="f.dueAt" :status="status" />
          </template>
          <span v-else class="text-sm text-faint">None</span>
        </dd>
      </div>
      <div class="sk-fact">
        <dt>{{ f.fixers.length > 1 ? "Assignees" : "Assignee" }}</dt>
        <dd class="sk-fact-list">
          <FindingFixers :fixers="f.fixers" :editable="a.canRemediate" :customer="a.view === 'full' ? (f.engagement.customerId ?? OWN_CUSTOMER) : undefined" @add="setFixer($event, true)" @remove="setFixer($event, false)" />
        </dd>
      </div>
      <div class="sk-fact">
        <dt>Ticket</dt>
        <dd>
          <input
            v-if="a.canRemediate"
            v-model="ticket"
            type="text"
            placeholder="Ticket key or link"
            aria-label="Ticket"
            class="-mx-1.5 h-(--fact-row) w-[calc(100%+0.75rem)] rounded-md bg-transparent px-1.5 text-sm text-ink-2 outline-none placeholder:text-muted hover:bg-hover focus:bg-panel focus:ring-1 focus:ring-accent"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @blur="saveTicket"
          />
          <a v-else-if="ticketIsLink" :href="f.ticket" target="_blank" rel="noopener" class="sk-fact-text block truncate text-sm sk-link">{{ f.ticket.replace(/^https?:\/\//, "") }}</a>
          <p v-else class="sk-fact-text truncate text-sm" :class="f.ticket ? 'font-mono text-xs text-ink-2' : 'text-faint'">{{ f.ticket || "None" }}</p>
        </dd>
      </div>
    </dl>

    <div v-if="status === 'risk_accepted'" class="rounded-md bg-sunken px-3 py-2.5">
      <p class="flex items-center gap-1.5 text-sm font-medium text-ink"><Icon name="shield-half" :size="14" class="text-muted" />Risk accepted<template v-if="f.riskUntil"> until {{ formatDate(f.riskUntil, { day: "numeric", month: "long", year: "numeric" }) }}</template></p>
      <p v-if="f.riskReason" class="mt-1 whitespace-pre-wrap text-sm text-ink-2">{{ f.riskReason }}</p>
      <Button v-if="a.canAcceptRisk || a.canRemediate" class="mt-2" size="xs" variant="secondary" icon="rotate-ccw" @click="withdrawRisk">Withdraw and reopen</Button>
    </div>

    <div v-if="pending" class="rounded-md bg-info-soft px-3 py-2.5 text-sm text-ink-2">
      <p class="flex items-center gap-1.5 font-medium text-info"><Icon name="hourglass" :size="14" />Waiting for a retest</p>
      <p class="mt-0.5 text-xs text-muted">Requested by {{ pending.requestedBy?.name ?? "the owner" }}<template v-if="pending.requestedAt">{{ ` ${timeAgo(pending.requestedAt)}` }}</template></p>
    </div>

    <div v-if="!finished" class="flex flex-col gap-2">
      <Button v-if="a.canRetest" :variant="pending ? 'primary' : 'secondary'" icon="flask-conical" @click="openDialog('result')">Record retest result</Button>
      <Button v-if="a.canRemediate && (status === 'open' || status === 'in_progress')" variant="primary" icon="repeat" @click="openDialog('retest')">Request a retest</Button>
      <Button v-if="a.canRemediate && pending" variant="secondary" icon="x" @click="cancelRetest">Cancel retest request</Button>
      <Button v-if="a.canAcceptRisk && status !== 'risk_accepted'" variant="secondary" icon="shield-half" @click="openDialog('risk')">Accept risk</Button>
      <Button v-if="a.canRetest || a.canReview" variant="ghost" icon="circle-off" @click="openDialog('false_positive')">Mark as false positive</Button>
    </div>
    <p v-else-if="f.resolvedAt" class="flex items-center gap-1.5 text-sm text-muted">
      <Icon :name="status === 'resolved' ? 'shield-check' : 'circle-off'" :size="14" />
      {{ status === "resolved" ? "Fix verified" : "Closed as a false positive" }} {{ formatDate(f.resolvedAt, { day: "numeric", month: "short", year: "numeric" }) }}
    </p>

    <div v-if="f.retests.length" class="flex flex-col gap-2 border-t border-line pt-4">
      <h3 class="text-xs font-medium text-muted">Retests</h3>
      <FindingRetestList :finding-id="f.id" :retests="f.retests" :evidence="retestEvidence" :can-retest="a.canRetest" @changed="changed()" />
    </div>

    <Dialog v-model:open="dialogOpen" :size="dialog === 'result' ? 'lg' : 'md'" :title="dialog ? TITLES[dialog].title : ''" :description="dialog ? TITLES[dialog].description : ''">
      <form v-if="last" id="sk-remediation-form" class="flex flex-col gap-4" @submit.prevent="dialogValid && submit()" @paste="box?.pasteFiles($event)">
        <Segmented
          v-if="last === 'result'"
          v-model="result"
          full
          aria-label="Result of the retest"
          :options="[
            { label: 'Fixed', value: 'passed', icon: 'shield-check' },
            { label: 'Still open', value: 'failed', icon: 'shield-x' },
          ]"
        />
        <TextArea
          v-model="note"
          :rows="4"
          autofocus
          :label="last === 'retest' ? 'What changed' : last === 'risk' ? 'Why the risk is acceptable' : last === 'result' ? (result === 'failed' ? 'What still fails' : 'Notes (optional)') : 'Why it isn\'t a vulnerability'"
          :placeholder="last === 'retest' ? 'For example: the refund endpoint now checks the merchant of the payment (release 4.12).' : last === 'risk' ? 'For example: the service is retired in March and only reachable from the office network until then.' : ''"
          :help="last === 'risk' ? 'At least one sentence. Visible to the testers and the security team.' : undefined"
        />
        <template v-if="last === 'result'">
          <FindingProofBox ref="box" v-model="proof" v-model:text="proofText" label="Evidence (optional)" :disabled="busy" @error="proofError = $event" />
          <p v-if="proofError" class="text-sm text-danger" role="alert">{{ proofError }}</p>
          <div v-if="proof.length || proofText.trim()" class="flex flex-col gap-2">
            <Checkbox v-if="proofText.trim() || proof.some((p) => p.kind === 'http' || p.kind === 'text')" v-model="shortenSecrets" label="Shorten passwords, tokens and cookies" />
            <Checkbox v-model="internal" label="Internal: hide the evidence from the system owner" />
          </div>
        </template>
        <DatePicker v-if="last === 'risk'" v-model="until" label="Accepted until" :min="minUntil" :max="maxUntil" required
          :help="`At most ${plural(maxDays, 'day')} from today. Then the finding reopens.`" />
      </form>
      <template #footer>
        <Button variant="ghost" @click="dialog = null">Cancel</Button>
        <Button variant="primary" type="submit" form="sk-remediation-form" :loading="busy" :disabled="!dialogValid">{{ last ? TITLES[last].action : "" }}</Button>
      </template>
    </Dialog>
  </section>
</template>
