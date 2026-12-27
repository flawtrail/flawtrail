<script setup lang="ts">
import { ASK_LIMITS, RETEST_MONTHS, RETEST_REMIND_WEEKS, askQuestionText, everyMonths, type AskQuestion } from "@flawtrail/core";
import { Button, Menu, Select, Switch, toast, type MenuEntry } from "@flawtrail/ui";

// Who can ask the security team for a test, what they are asked, and how often
// systems are tested. All of it is off until somebody turns it on here.
useHead({ title: "Asking for tests" });

interface Settings { askOwners: boolean; askCustomers: boolean; askQuestions: AskQuestion[]; retestMonths: number; retestRemindWeeks: number }
const { data, refresh } = await useFetch<Settings>("/api/settings", { key: "settings-asking" });
const s = computed(() => data.value!);
const { refresh: loadMe } = useMe();

async function change(body: Partial<Settings>, quiet = false) {
  try {
    await api("/api/settings", { method: "PATCH", body, quiet });
  } finally {
    await refresh();
  }
}
const set = (body: Partial<Settings>) => change(body).then(() => void loadMe(), () => undefined);

// ── Questions ──
const editing = ref<AskQuestion | null>(null);
const dialog = ref(false);
function edit(q: AskQuestion | null) {
  editing.value = q;
  dialog.value = true;
}
const questions = computed(() => s.value.askQuestions);
const saveQuestion = (q: AskQuestion) => change({ askQuestions: editing.value ? questions.value.map((x) => (x.id === q.id ? q : x)) : [...questions.value, q] }, true);
async function remove(q: AskQuestion) {
  const before = questions.value;
  await change({ askQuestions: before.filter((x) => x.id !== q.id) }).then(
    () => toast.success("Question removed", { description: "Answers that were given already stay.", action: { label: "Undo", onClick: () => void set({ askQuestions: before }) } }),
    () => undefined,
  );
}
function move(from: number, to: number) {
  if (from === to || to < 0 || to >= questions.value.length) return;
  const list = [...questions.value];
  list.splice(to, 0, ...list.splice(from, 1));
  data.value = { ...s.value, askQuestions: list };
  void set({ askQuestions: list });
}
const dragging = ref<number | null>(null);
const over = ref<number | null>(null);
function start(e: DragEvent, i: number) {
  dragging.value = i;
  e.dataTransfer?.setData("text/plain", String(i));
}
function drop() {
  if (dragging.value !== null && over.value !== null) move(dragging.value, over.value);
  dragging.value = over.value = null;
}
const menu = (i: number): MenuEntry[] => [
  { label: "Move up", icon: "arrow-up", disabled: i === 0, onSelect: () => move(i, i - 1) },
  { label: "Move down", icon: "arrow-down", disabled: i === questions.value.length - 1, onSelect: () => move(i, i + 1) },
];

// ── Again and again ──
const months = [{ value: "0", label: "No fixed time" }, ...RETEST_MONTHS.map((n) => ({ value: String(n), label: everyMonths(n) }))];
const weeks = RETEST_REMIND_WEEKS.map((n) => ({ value: String(n), label: `${n} weeks before` }));
</script>

<template>
  <AppPage kind="form" title="Asking for tests" description="What system owners and customers see when they ask for a test.">
    <template #actions>
      <Button variant="secondary" icon="eye" @click="navigateTo('/ask?preview=1')">See the form</Button>
    </template>
    <div class="sk-card">
      <AskSection title="Who may ask" help="Everybody else doesn't see the button.">
        <Switch :model-value="s.askOwners" size="md" label="System owners" help="For the systems they own" @update:model-value="set({ askOwners: $event })" />
        <Switch :model-value="s.askCustomers" size="md" label="People at a customer" help="For their own company's systems" @update:model-value="set({ askCustomers: $event })" />
        <p v-if="!s.askOwners && !s.askCustomers" class="text-xs text-muted">While both are off, only people who manage engagements can use the form, for a test they plan themselves.</p>
      </AskSection>
      <AskSection title="Your own questions" help="They come after what Flawtrail always asks: system, kind of test, dates and contact.">
        <ol v-if="questions.length" class="divide-y divide-line rounded-lg border border-line">
          <li
            v-for="(q, i) in questions"
            :key="q.id"
            draggable="true"
            :class="['flex items-center gap-2 py-2.5 pr-2 pl-3', dragging === i && 'opacity-40', over === i && dragging !== i && 'bg-accent-soft']"
            @dragstart="start($event, i)"
            @dragover.prevent="over = i"
            @drop.prevent="drop"
            @dragend="((dragging = null), (over = null))"
          >
            <Menu :items="menu(i)">
              <Button variant="ghost" size="xs" square icon="grip-vertical" class="cursor-grab text-faint" :aria-label="`Move “${q.question}”`" />
            </Menu>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ q.question }}</p>
              <p class="text-xs text-muted">{{ askQuestionText(q) }}</p>
            </div>
            <Button variant="ghost" square icon="pencil-line" :aria-label="`Change “${q.question}”`" @click="edit(q)" />
            <Button variant="ghost" square icon="trash-2" :aria-label="`Remove “${q.question}”`" @click="remove(q)" />
          </li>
        </ol>
        <div>
          <Button variant="secondary" icon="plus" :disabled="questions.length >= ASK_LIMITS.questions" @click="edit(null)">Add a question</Button>
          <p v-if="questions.length >= ASK_LIMITS.questions" class="mt-2 text-xs text-muted">{{ ASK_LIMITS.questions }} questions are the most there can be.</p>
        </div>
      </AskSection>
      <AskSection title="Test again" help="Reminds the owner and whoever led the last test.">
        <div class="grid items-start gap-4 sm:grid-cols-2">
          <Select :model-value="String(s.retestMonths)" label="How often systems are tested" help="Each system can have its own." :options="months" @update:model-value="set({ retestMonths: Number($event) })" />
          <Select :model-value="String(s.retestRemindWeeks)" label="Remind them" :options="weeks" @update:model-value="set({ retestRemindWeeks: Number($event) })" />
        </div>
      </AskSection>
    </div>
    <AskQuestionDialog v-model:open="dialog" :question="editing" :save="saveQuestion" />
  </AppPage>
</template>
