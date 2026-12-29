<script setup lang="ts">
import { NARRATIVE_FIELDS, findTodos, findingTodos, type DocNode, type ReportData } from "@flawtrail/core";
import { Button, Dialog, Icon, TextArea, TextField } from "@flawtrail/ui";
import type { AgentChange } from "~/utils/finding-types";
import type { MissingInText } from "~/utils/report-components";

// Delivering the report: the findings that passed QA are released to their
// system owners (remediation and the SLA clock start), the report is frozen
// as a version and its PDF is rendered. Findings still in QA stay out; the
// server says how many, and delivering anyway is a deliberate second step.

const props = defineProps<{ engagement: EngagementDetail }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{
  delivered: [r: { version: number; released: number; jobId: string }];
  /** To one of the TODOs in a section, counted from 0. */
  todo: [section: string, n: number];
  /** Look at what an agent changed in this section. */
  changes: [section: string];
  section: [section: string];
}>();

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

const { checks, loading: checking, failed: pluginsFailed, run: runChecks } = usePluginChecks("delivery", () => props.engagement.id);

// What is looked at before each delivery, in the words of the message for when that couldn't be done.
const CHECKS = {
  "unfinished text": checkTodos,
  "missing fields": checkFields,
  "attack paths with missing findings": checkPaths,
  "changes by agents": checkSections,
  "missing components": checkComponents,
};
type Check = keyof typeof CHECKS;
const unchecked = ref<Check[]>([]);
const looking = ref(false);
let turn = 0;
/** No warning must mean that there is nothing to warn about: until they have answered, nobody can deliver, and one that fails says so. */
async function look(which = Object.keys(CHECKS) as Check[]) {
  const mine = ++turn;
  looking.value = true;
  const done = await Promise.allSettled(which.map((w) => CHECKS[w]()));
  if (mine !== turn) return;
  unchecked.value = which.filter((_, i) => done[i]!.status === "rejected");
  looking.value = false;
}
const failed = computed(() => [...unchecked.value, ...(pluginsFailed.value ? ["what the plugins check"] : [])]);
function lookAgain() {
  if (pluginsFailed.value) void runChecks();
  if (unchecked.value.length) void look(unchecked.value);
}
const wait = { timeout: 30_000 };
function start() {
  if (!open.value) return;
  if (!props.engagement.pluginsExcluded) void runChecks();
  unchecked.value = [];
  void look();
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
  if (!ws.value) throw new Error("The words to look for aren't loaded.");
  const words = ws.value.todoWords;
  if (!words.length) return;
  const at = `/engagements/${props.engagement.id}`;
  const r = await $fetch<{ sections: { id: string; title: string; content: DocNode | null }[]; data: ReportData }>(`/api${at}/report`, { query: { drafts: "0" }, ...wait });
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
  const { items, section } = await $fetch<{ items: AttackPathData[]; section: unknown }>(`/api/engagements/${props.engagement.id}/attack-paths`, wait);
  if (section) left.value = items.filter((p) => p.inReport).map((p) => ({ title: p.title, n: notInReport(p).length })).filter((p) => p.n);
}

// What the theme or the organisation wants on a finding can change after its QA.
const incomplete = ref<{ id: string; ref: string; labels: string[] }[]>([]);
async function checkFields() {
  incomplete.value = [];
  const r = await $fetch<{ items: { id: string; ref: string; labels: string[] }[] }>(`/api/engagements/${props.engagement.id}/findings/incomplete`, wait);
  incomplete.value = r.items;
}
// What agents wrote in the report itself has no QA. So whoever delivers it hears what nobody has read.
const unread = ref<{ id: string; title: string; change: AgentChange }[]>([]);
async function checkSections() {
  unread.value = [];
  const r = await $fetch<{ items: { id: string; title: string; change: AgentChange }[] }>(`/api/engagements/${props.engagement.id}/sections/unread`, wait);
  unread.value = r.items;
}
function showChanges(section: string) {
  open.value = false;
  emit("changes", section);
}

// Another theme, or a newer version of the same one, doesn't have to have what somebody put in a text.
const lacking = ref<MissingInText[]>([]);
async function checkComponents() {
  lacking.value = [];
  const r = await $fetch<{ items: MissingInText[] }>(`/api/engagements/${props.engagement.id}/missing-components`, { query: { ready: "1" }, ...wait });
  lacking.value = r.items;
}
function goToMissing({ kind, id }: MissingInText) {
  open.value = false;
  if (kind === "finding") void navigateTo(`/engagements/${props.engagement.id}/findings/${id}`);
  else setTimeout(() => emit("section", id));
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
      body: { versionLabel: versionLabel.value.trim() || undefined, note: note.value.trim(), force, unread: Object.fromEntries(unread.value.map((s) => [s.id, s.change.version])) },
      quiet: true,
    });
    open.value = false;
    emit("delivered", r);
  } catch (e) {
    const err = e as { statusCode?: number; data?: { data?: { code?: string; byState?: Record<string, number> } } };
    const data = err.data?.data;
    if (err.statusCode === 409 && data?.code === "unapproved") unapproved.value = { message: errorMessage(e), byState: data.byState ?? {} };
    else error.value = errorMessage(e, "The report couldn't be delivered.");
    if (err.statusCode === 409 && data?.code === "sections") await look(["changes by agents"]);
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
            <template v-if="redelivery"> Findings you already released keep their dates. New ones are released now.</template>
            <template v-else> {{ f.ready === 1 ? "It is" : "They are" }} released to {{ engagement.customer ? engagement.customer.name : "the owners of their systems" }}, and {{ f.ready === 1 ? "its due date is counted" : "their due dates are counted" }} from today.</template>
          </span>
        </li>
        <li class="flex gap-2.5">
          <Icon name="file-check-2" :size="16" class="mt-0.5 shrink-0 text-muted" />
          <span>The report is saved as version {{ engagement.reports.length + 1 }} with {{ engagement.keeps ? `version ${engagement.keeps.version} of the theme ${engagement.keeps.name}` : "the current theme" }}, with a PDF. Later edits don't change it.</span>
        </li>
        <li class="flex gap-2.5">
          <Icon name="users" :size="16" class="mt-0.5 shrink-0 text-muted" />
          <span>{{ engagement.customer ? `Everybody who works at ${engagement.customer.name}` : "System owners" }} can read the delivered report. Comments and drafts stay internal.</span>
        </li>
      </ul>

      <p v-if="pending && !unapproved" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>{{ plural(pending, "finding") }} {{ pending === 1 ? "is" : "are" }} still in triage or QA and won't be in the report.</span>
      </p>

      <p v-if="f.noSystem" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          {{ plural(f.noSystem, "finding") }} {{ f.noSystem === 1 ? "has" : "have" }} no system. {{ f.noSystem === 1 ? "It goes" : "They go" }} into the report, but no owner is asked to fix {{ f.noSystem === 1 ? "it" : "them" }}.
          <NuxtLink :to="`/engagements/${engagement.id}/findings?system=none&state=ready`" class="font-medium underline underline-offset-2" @click="open = false">Choose a system first</NuxtLink>
        </span>
      </p>

      <p v-if="left.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          {{ left.length === 1 ? `The attack path “${left[0]!.title}” uses` : `${left.length} attack paths use` }} findings that won't be in the report. Those steps are shown without the finding, and steps without their own text are left out.
          <NuxtLink :to="`/engagements/${engagement.id}/paths`" class="font-medium underline underline-offset-2" @click="open = false">Review {{ left.length === 1 ? "it" : "them" }}</NuxtLink>
        </span>
      </p>

      <p v-if="incomplete.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          Missing {{ missing }} on
          <template v-for="(x, i) in incomplete.slice(0, 5)" :key="x.id">{{ i ? ", " : "" }}<NuxtLink :to="`/engagements/${engagement.id}/findings/${x.id}`" class="whitespace-nowrap font-medium underline underline-offset-2" @click="open = false">{{ x.ref }}</NuxtLink></template><template v-if="incomplete.length > 5"> and {{ incomplete.length - 5 }} more</template>. Empty fields are left out of the report.
        </span>
      </p>

      <UnfinishedWarning :items="todos" @go="goTo" />
      <ReportMissing :items="lacking" :title="$t('writing.missing.inReport', { count: lacking.length })" :note="$t('writing.missing.inReportNote')" links @go="goToMissing" />

      <div v-if="unread.length" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="bot" :size="15" class="mt-0.5 shrink-0" />
        <div class="min-w-0">
          <p>Agents changed {{ plural(unread.length, "section") }} that nobody has marked as read. Delivering includes {{ unread.length === 1 ? "it" : "them" }} as {{ unread.length === 1 ? "it is" : "they are" }}.</p>
          <ul class="mt-1 flex flex-col gap-1">
            <li v-for="s in unread" :key="s.id" class="[overflow-wrap:anywhere]">
              <button type="button" class="text-left font-medium underline underline-offset-2" @click="showChanges(s.id)">{{ s.title }}</button>
              <span class="ml-1.5 text-xs">{{ s.change.since ? changedBy(s.change) : addedBy(s.change) }}</span>
            </li>
          </ul>
        </div>
      </div>

      <PluginChecks :checks="checks" :loading="checking" />

      <p v-if="failed.length" role="alert" class="flex gap-2 rounded-md bg-[var(--sk-attention-soft)] px-3 py-2 text-warning">
        <Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />
        <span>
          Couldn't check the report for {{ new Intl.ListFormat("en-GB").format(failed) }}.
          <button type="button" class="font-medium underline underline-offset-2" @click="lookAgain">Try again</button>
        </span>
      </p>

      <div class="grid gap-3 sm:grid-cols-[9rem_1fr]">
        <TextField v-model="versionLabel" label="Version" placeholder="1.0" />
        <div />
      </div>
      <TextArea v-model="note" label="Version note" placeholder="What this version covers, or what changed since the last one" :rows="3" autosize />

      <div v-if="unapproved" class="rounded-md border border-[color-mix(in_oklab,var(--sk-attention)_45%,transparent)] bg-[var(--sk-attention-soft)] px-3 py-2.5 text-warning">
        <p class="flex gap-2 font-medium"><Icon name="triangle-alert" :size="15" class="mt-0.5 shrink-0" />{{ unapproved.message }}</p>
        <ul class="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-6 text-xs">
          <li v-for="(n, s) in unapproved.byState" :key="s">{{ stateMeta(String(s)).label }}: {{ n }}</li>
        </ul>
        <p class="mt-1.5 pl-6 text-xs">If you deliver now, they are left out. They can go into the next version.</p>
      </div>
      <p v-if="error" class="flex gap-2 rounded-md bg-danger/5 px-3 py-2 text-danger" role="alert"><Icon name="circle-alert" :size="15" class="mt-0.5 shrink-0" />{{ error }}</p>
    </div>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="unapproved" variant="primary" icon="send" :loading="busy || looking" @click="deliver(true)">Deliver without them</Button>
      <Button v-else variant="primary" icon="send" :loading="busy || looking" @click="deliver(false)">Deliver version {{ versionLabel || engagement.reports.length + 1 }}</Button>
    </template>
  </Dialog>
</template>
