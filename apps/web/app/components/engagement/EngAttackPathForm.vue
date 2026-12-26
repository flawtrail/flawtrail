<script setup lang="ts">
import { SEVERITIES, SEVERITY_META } from "@flawtrail/core";
import { Button, ErrorText, Menu, Select, Switch, TextArea, TextField, type MenuEntry } from "@flawtrail/ui";
import type { PickerItem } from "~/utils/finding-types";

// Writing an attack path, in the page where it will stand. A step needs a
// finding or some words of its own, or both. It is saved whole.
const props = defineProps<{ draft: AttackPathDraft; findings: PathFinding[]; saving?: boolean; error?: string | null; isNew?: boolean }>();
const emit = defineEmits<{ save: [draft: AttackPathDraft]; cancel: [] }>();
const dirty = defineModel<boolean>("dirty", { default: false });

let seq = 0;
const keyed = (s: AttackPathDraft["steps"][number]) => ({ ...s, key: `s${seq++}` });
type Row = ReturnType<typeof keyed>;
const blank = () => keyed({ findingId: null, title: "", text: "" });

const title = ref(props.draft.title);
const severity = ref(props.draft.severity);
const outcome = ref(props.draft.outcome);
const inReport = ref(props.draft.inReport);
const steps = ref<Row[]>(props.draft.steps.map(keyed));

const draft = computed<AttackPathDraft>(() => ({
  title: title.value.trim(),
  severity: severity.value,
  outcome: outcome.value.trim(),
  inReport: inReport.value,
  steps: steps.value.map(({ key: _key, ...s }) => ({ ...s, title: s.title.trim(), text: s.text.trim() })),
}));
const before = JSON.stringify(draft.value);
watch(draft, (d) => (dirty.value = JSON.stringify(d) !== before));

// ── The severity follows the worst finding until someone chooses it ──
const byId = computed(() => new Map(props.findings.map((f) => [f.id, f])));
const chosen = ref(!props.isNew);
const worst = computed(() => worstSeverity(steps.value.flatMap((s) => byId.value.get(s.findingId ?? "") ?? [])));
watch(worst, (w) => {
  if (w && !chosen.value) severity.value = w;
});
const severityOptions = SEVERITIES.map((s) => ({ value: s, label: SEVERITY_META[s].label, swatch: `var(--sk-sev-${s})` }));

// ── Steps ──
const items = computed<PickerItem[]>(() => props.findings.map((f) => ({ value: f.id, label: f.ref ? `${f.ref}  ${f.title}` : f.title, hint: SEVERITY_META[f.severity as keyof typeof SEVERITY_META]?.label })));
const list = ref<HTMLElement | null>(null);
const full = computed(() => steps.value.length >= MAX_STEPS);

function focusStep(key: string) {
  void nextTick(() => list.value?.querySelector<HTMLElement>(`[data-step="${key}"] input`)?.focus());
}
function insert(at: number) {
  const row = blank();
  steps.value.splice(at, 0, row);
  focusStep(row.key);
}
function move(i: number, by: number) {
  const [row] = steps.value.splice(i, 1);
  steps.value.splice(i + by, 0, row!);
}
const stepMenu = (i: number): MenuEntry[] => [
  { label: "Move up", icon: "arrow-up", disabled: i === 0, onSelect: () => move(i, -1) },
  { label: "Move down", icon: "arrow-down", disabled: i === steps.value.length - 1, onSelect: () => move(i, 1) },
  { label: "Add a step below", icon: "plus", disabled: full.value, onSelect: () => insert(i + 1) },
  { separator: true },
  { label: "Remove", icon: "trash-2", danger: true, disabled: steps.value.length === 1, onSelect: () => steps.value.splice(i, 1) },
];

// ── Saving ──
const tried = ref(false);
const titleError = computed(() => (tried.value && !title.value.trim() ? "Give the path a name." : null));
const stepError = (s: Row) => (tried.value && !s.findingId && !s.title.trim() ? "Choose a finding, or say what happens here." : null);
function save() {
  tried.value = true;
  if (!draft.value.title || draft.value.steps.some((s) => !s.findingId && !s.title)) return;
  emit("save", draft.value);
}
</script>

<template>
  <form class="flex flex-col gap-5" :aria-label="isNew ? 'New attack path' : `Edit ${draft.title}`" @submit.prevent="save">
    <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
      <TextField v-model="title" label="Name" placeholder="From a forwarded email to every invoice" :error="titleError" :maxlength="200" :autofocus="isNew" />
      <Select :model-value="severity" label="Severity as a whole" :options="severityOptions" @update:model-value="(v) => v && ((severity = v), (chosen = true))" />
    </div>

    <fieldset class="min-w-0">
      <legend class="text-sm font-medium text-ink">Steps</legend>
      <p class="mt-0.5 text-xs text-muted">What the attacker does, in order. Choose the finding that makes a step possible, or describe it in your own words.</p>
      <ol ref="list" class="mt-3">
        <li v-for="(s, i) in steps" :key="s.key" :data-step="s.key" class="relative flex gap-3 pb-5 before:absolute before:bottom-0 before:left-3 before:top-7 before:w-px before:bg-line-strong">
          <span class="mt-1 grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-2xs font-semibold tabular-nums text-ink-2" aria-hidden="true">{{ i + 1 }}</span>
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <div class="flex items-start gap-2">
              <TextField v-model="s.title" class="min-w-0 flex-1" :aria-label="`Step ${i + 1}: what happens`" :placeholder="byId.get(s.findingId ?? '')?.title ?? 'What happens in this step'" :error="stepError(s)" :maxlength="300" />
              <Menu :items="stepMenu(i)" placement="bottom-end">
                <Button variant="ghost" size="sm" icon="ellipsis" square :aria-label="`Actions for step ${i + 1}`" />
              </Menu>
            </div>
            <FindingSearchPicker :items="items" :value="s.findingId" placeholder="Search by title or ID" clear-label="No finding" empty="No finding here matches." width="w-[min(26rem,calc(100vw-2rem))]" @select="(v) => (s.findingId = v)">
              <button type="button" class="-ml-1.5 inline-flex min-h-7 max-w-full items-center gap-2 self-start rounded-md px-1.5 text-left text-sm hover:bg-hover pointer-coarse:min-h-10" :aria-label="`Finding for step ${i + 1}: ${byId.get(s.findingId ?? '')?.title ?? 'none'}`">
                <template v-if="byId.get(s.findingId ?? '')">
                  <SeverityBadge :severity="byId.get(s.findingId!)!.severity" variant="square" />
                  <RefTag v-if="byId.get(s.findingId!)!.ref" :value="byId.get(s.findingId!)!.ref" />
                  <span class="truncate text-ink-2">{{ byId.get(s.findingId!)!.title }}</span>
                </template>
                <span v-else class="text-muted">Choose a finding</span>
              </button>
            </FindingSearchPicker>
            <TextArea v-model="s.text" :aria-label="`Step ${i + 1}: details`" placeholder="How it was done, if the finding doesn't say it" :rows="1" autosize />
          </div>
        </li>
      </ol>
      <Button type="button" variant="ghost" size="sm" icon="plus" :disabled="full" @click="insert(steps.length)">Add a step</Button>
      <p v-if="full" class="mt-1 text-xs text-muted">A path can have at most {{ MAX_STEPS }} steps.</p>
    </fieldset>

    <TextArea v-model="outcome" label="What it led to" placeholder="Read access to the invoices of every customer" :rows="1" autosize />
    <Switch v-model="inReport" label="In the report" help="Off keeps it with the team." />

    <ErrorText v-if="error">{{ error }}</ErrorText>
    <div class="flex justify-end gap-2">
      <Button type="button" variant="ghost" @click="emit('cancel')">Cancel</Button>
      <Button type="submit" variant="primary" :loading="saving">{{ isNew ? "Add the path" : "Save" }}</Button>
    </div>
  </form>
</template>
