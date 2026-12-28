<script setup lang="ts">
import { NARRATIVE_FIELDS, findTodos, findingTodos, type DocNode, type ReportData } from "@flawtrail/core";
import { Button, Dialog, Icon, TextArea, TextField } from "@flawtrail/ui";

// Delivering the report: the findings that passed QA are released to their
// system owners (remediation and the SLA clock start), the report is frozen
// as a version and its PDF is rendered. Findings still in QA stay out; the
// server says how many, and delivering anyway is a deliberate second step.

const props = defineProps<{ engagement: EngagementDetail }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ delivered: [r: { version: number; released: number; jobId: string }]; /** To one of the TODOs in a section, counted from 0. */ todo: [section: string, n: number] }>();

const versionLabel = ref("");
const note = ref("");
const busy = ref(false);
const error = ref("");
const unapproved = ref<{ message: string; byState: Record<string, number> } | null>(null);

/** The next label after the last delivery: 1.0 → 1.1, 2 → 3; the engagement's label before the first. */
function nextLabel(): string {
  const e = props.engagement;
  const last = e.reports[0];
  if (!last) return e.versionLabel || "1.0";
  const m = /^(\d+)(?:\.(\d+))?$/.exec(last.versionLabel.trim());
  if (!m) return e.versionLabel !== last.versionLabel ? e.versionLabel : "";
  return m[2] !== undefined ? `${m[1]}.${Number(m[2]) + 1}` : String(Number(m[1]) + 1);
}

const { checks, loading: checking, run: runChecks } = usePluginChecks("delivery", () => props.engagement.id);
function start() {
  if (!open.value) return;
  if (!props.engagement.pluginsExcluded) void runChecks();
  void checkTodos();
  void checkPaths();
  void checkFields();
  versionLabel.value = nextLabel();
  note.value = "";
  error.value = "";
  unapproved.value = null;
}
watch(open, start);
// A link can open the page with this dialog already up.
onMounted(start);

// What somebody still had to write, in what this version will hold.
const { data: ws } = useWorkspace();
const todos = ref<{ where: string; text: string; to?: string; section?: string; n: number }[]>([]);
async function checkTodos() {
  todos.value = [];
  const words = ws.value?.todoWords ?? [];
  if (!words.length) return;
  const at = `/engagements/${props.engagement.id}`;
  const r = await $fetch<{ sections: { id: string; title: string; content: DocNode | null }[]; data: ReportData }>(`/api${at}/report`, { query: { drafts: "0" } }).catch(() => null);
  if (!r) return;
  const part = (key: string) => NARRATIVE_FIELDS.find((x) => x.key === key)!.label;
  todos.value = [
    ...r.sections.flatMap((s) => findTodos(s.content, words).map((t, n) => ({ where: s.title, text: t.text, section: s.id, n }))),
    ...r.data.findings.flatMap((x) => findingTodos(x, words).map((t, n) => ({ where: `${x.ref}, ${part(t.section)}`, text: t.text, to: `${at}/findings/${x.id}?todo=${n + 1}`, n }))),
  ];
}
function goTo(i: number) {
  open.value = false;
  const { section, n } = todos.value[i]!;
  // After this turn, because a dialog that closes keeps the focus to itself until then.
  if (section) setTimeout(() => emit("todo", section, n));
}

// A step whose finding isn't in the report keeps its own words, but the reader can't look it up.
const left = ref<{ title: string; n: number }[]>([]);
async function checkPaths() {
  left.value = [];
  if (!props.engagement.counts.attackPaths) return;
  const { items, section } = await $fetch<{ items: AttackPathData[]; section: unknown }>(`/api/engagements/${props.engagement.id}/attack-paths`).catch(() => ({ items: [], section: null }));
  if (section) left.value = items.filter((p) => p.inReport).map((p) => ({ title: p.title, n: notInReport(p).length })).filter((p) => p.n);
}

// What the theme or the organisation wants on a finding can change after its QA.
const incomplete = ref<{ id: string; ref: string; labels: string[] }[]>([]);
async function checkFields() {
  incomplete.value = [];
  const r = await $fetch<{ items: { id: string; ref: string; labels: string[] }[] }>(`/api/engagements/${props.engagement.id}/findings/incomplete`).catch(() => null);
  if (r) incomplete.value = r.items;
}
const missing = computed(() => new Intl.ListFormat("en-GB").format(new Set(incomplete.value.flatMap((x) => x.labels))));

const f = computed(() => props.engagement.findings);
const pending = computed(() => f.value.triage + f.value.draft + f.value.inReview);
const redelivery = computed(() => props.engagement.reports.length > 0);

async function deliver(force = false) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const r = await api<{ version: number; released: number; jobId: string }>(`/api/engagements/${props.engagement.id}/deliver`, {
      method: "POST",
      body: { versionLabel: versionLabel.value.trim() || undefined, note: note.value.trim(), force },
      quiet: true,
    });
    open.value = false;
    emit("delivered", r);
  } catch (e) {
    const err = e as { statusCode?: number; data?: { data?: { code?: string; byState?: Record<string, number> } } };
    const data = err.data?.data;
    if (err.statusCode === 409 && data?.code === "unapproved") unapproved.value = { message: errorMessage(e), byState: data.byState ?? {} };
    else error.value = errorMessage(e, "The report couldn't be delivered.");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="redelivery ? 'Deliver a new version' : 'Deliver the report'" size="md">
    <div class="flex flex-col gap-4 text-sm text-ink-2">
      <ul class="flex flex-col gap-2.5">
        <li class="flex gap-2.5">
          <Icon name="bug" :size="16" class="mt-0.5 shrink-0 text-muted" />
          <span>
            <strong class="font-semibold text-ink">{{ plural(f.ready, "finding") }}</strong> passed QA and {{ f.ready === 1 ? "goes" : "go" }} into the report.
            <template v-if="redelivery"> Findings released before keep their dates; new ones are released now.</template>
            <template v-else> {{ f.ready === 1 ? "It is" : "They are" }} released to {{ engagement.customer ? engagement.customer.name : "the owners of their systems" }}, and {{ f.ready === 1 ? "its fix deadline starts" : "their fix deadlines start" }} today.</template>
          </span>
        </li>
        <li class="flex gap-2.5">
          <Icon name="file-check-2" :size="16" class="mt-0.5 shrink-0 text-muted" />
          <span>The report is frozen as version {{ engagement.reports.length + 1 }} with {{ engagement.keeps ? `version ${engagement.keeps.version} of the theme ${engagement.keeps.name}, which it stays on` : "today's theme" }}, and its PDF is rendered. Later edits don't change it.</span>
        </li>
        <li class="flex gap-2.5">
          <Icon name="users" :size="16" class="mt-0.5 shrink-0 text-muted" />
          <span>{{ engagement.customer ? `Everybody who works at ${engagement.customer.name}` : "System owners" }} can read the delivered report. Report comments and drafts stay with the team.</span>
        </li>
      </ul>

      <p v-if="pending && !unapproved" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>{{ plural(pending, "finding") }} {{ pending === 1 ? "is" : "are" }} still in triage or QA and won't be in the report.</span>
      </p>

      <p v-if="f.noSystem" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          {{ plural(f.noSystem, "finding") }} {{ f.noSystem === 1 ? "has" : "have" }} no system. {{ f.noSystem === 1 ? "It goes" : "They go" }} into the report, but no owner gets {{ f.noSystem === 1 ? "it" : "them" }} to fix.
          <NuxtLink :to="`/engagements/${engagement.id}/findings?system=none&state=ready`" class="font-medium underline underline-offset-2" @click="open = false">Choose a system first</NuxtLink>
        </span>
      </p>

      <p v-if="left.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          {{ left.length === 1 ? `The attack path “${left[0]!.title}” uses` : `${left.length} attack paths use` }} findings that won't be in the report. Those steps lose their finding, and one without words of its own is left out.
          <NuxtLink :to="`/engagements/${engagement.id}/paths`" class="font-medium underline underline-offset-2" @click="open = false">Look at {{ left.length === 1 ? "it" : "them" }}</NuxtLink>
        </span>
      </p>

      <p v-if="incomplete.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          Not filled in: {{ missing }}, on
          <template v-for="(x, i) in incomplete.slice(0, 5)" :key="x.id">{{ i ? ", " : "" }}<NuxtLink :to="`/engagements/${engagement.id}/findings/${x.id}`" class="whitespace-nowrap font-medium underline underline-offset-2" @click="open = false">{{ x.ref }}</NuxtLink></template><template v-if="incomplete.length > 5"> and {{ incomplete.length - 5 }} more</template>. The report leaves out what is missing.
        </span>
      </p>

      <UnfinishedWarning :items="todos" @go="goTo" />

      <PluginChecks :checks="checks" :loading="checking" />

      <div class="grid gap-3 sm:grid-cols-[9rem_1fr]">
        <TextField v-model="versionLabel" label="Version" placeholder="1.0" />
        <div />
      </div>
      <TextArea v-model="note" label="Note for the record" placeholder="What this version covers, or what changed since the last one" :rows="3" autosize />

      <div v-if="unapproved" class="rounded-md border border-[color-mix(in_oklab,var(--sk-attention)_45%,transparent)] bg-[var(--sk-attention-soft)] px-3 py-2.5 text-warning">
        <p class="flex gap-2 font-medium"><Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />{{ unapproved.message }}</p>
        <ul class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-6 text-xs">
          <li v-for="(n, s) in unapproved.byState" :key="s">{{ stateMeta(String(s)).label }}: {{ n }}</li>
        </ul>
        <p class="mt-1.5 pl-6 text-xs">Deliver anyway to leave them out of this version; they can go into the next one.</p>
      </div>
      <p v-if="error" class="flex gap-2 rounded-md bg-danger/5 px-3 py-2 text-danger"><Icon name="circle-alert" :size="15" class="mt-0.5 shrink-0" />{{ error }}</p>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="unapproved" variant="primary" icon="send" :loading="busy" @click="deliver(true)">Deliver without them</Button>
      <Button v-else variant="primary" icon="send" :loading="busy" @click="deliver(false)">Deliver version {{ versionLabel || engagement.reports.length + 1 }}</Button>
    </template>
  </Dialog>
</template>
