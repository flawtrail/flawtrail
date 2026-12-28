<script setup lang="ts">
import { WRITING_ROLES, awayText, type Away } from "@flawtrail/core";
import { Button, DatePicker, Dialog, LoadingText, Select } from "@flawtrail/ui";
import type { TeamRow } from "./EngTeamEditor.vue";

// Who tests an engagement and when, in one window. It lists everyone whose role
// lets them test, and says who is booked or away on those days. Plugins can open
// it (PluginView.vue), but only the person who looks at it can choose and save.
const props = defineProps<{ engagement?: string; person?: string }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ saved: [] }>();

interface Plan {
  engagements: { id: string; code: string; title: string; start: string; end: string; customer: { id: string; name: string } | null; team: TeamRow[] }[];
  people: { id: string; name: string; title: string; vendor: string | null; role: string; customers: string[] | null }[];
  bookings: { personId: string; engagementId: string; code: string; start: string; end: string }[];
  away: (Away & { personId: string })[];
}
const plan = ref<Plan | null>(null);
const error = ref("");
const chosen = ref<string | null>(null);
const draft = reactive({ start: "" as string | null, end: "" as string | null, team: [] as TeamRow[] });
const engagement = computed(() => plan.value?.engagements.find((e) => e.id === chosen.value));
const person = computed(() => plan.value?.people.find((p) => p.id === props.person));

watch(open, async (now) => {
  if (!now) return;
  Object.assign(draft, { start: "", end: "", team: [] });
  [plan.value, chosen.value, error.value] = [null, null, ""];
  try {
    plan.value = await api<Plan>("/api/planning", { quiet: true });
    chosen.value = props.engagement || null;
    if (chosen.value && !engagement.value) error.value = "Only the engagement lead or a security lead can change the team, and only until the report is delivered.";
  } catch (e) {
    error.value = errorMessage(e);
  }
});

const roles = (team: TeamRow[]) => team.map((m) => `${m.id}:${m.role}`);
watch(engagement, (e) => {
  if (!e) return;
  Object.assign(draft, { start: e.start, end: e.end, team: [...e.team] });
  // Whom they came here to assign is on the list, for them to check and save.
  const p = person.value;
  if (p && !e.team.some((m) => m.id === p.id)) draft.team.push({ id: p.id, name: p.name, title: p.title, kind: "human", vendor: p.vendor, role: e.team.some((m) => m.role === "lead") ? "tester" : "lead" });
});
const newDates = computed(() => !!engagement.value && ((draft.start || "") !== engagement.value.start || (draft.end || "") !== engagement.value.end));
const changed = computed(() => newDates.value || (!!engagement.value && roles(draft.team).join() !== roles(engagement.value.team).join()));
const datesWrong = computed(() => !!draft.start && !!draft.end && draft.end < draft.start);

const days = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`);
/** Where somebody is besides this one: "on PT-26-017", "on holiday", "at DEF CON". */
const others = (id: string) => [
  ...(plan.value?.bookings ?? []).filter((b) => b.personId === id && b.engagementId !== chosen.value).map((b) => ({ start: b.start, end: b.end, where: `on ${b.code}` })),
  ...(plan.value?.away ?? []).filter((a) => a.personId === id).map((a) => ({ start: a.start, end: a.end, where: awayText(a) })),
];
/** For the calendar: when whom they came to assign isn't free, or else anybody who tests here. */
const taken = computed(() =>
  draft.team
    .filter((m) => WRITING_ROLES.includes(m.role) && (!person.value || m.id === person.value.id))
    .flatMap((m) => others(m.id).map(({ where, ...o }) => ({ ...o, note: `${m.name} is ${where}` }))),
);
/** Where somebody is in these days: "On PT-26-017 (12 Jan – 16 Jan), at DEF CON (15 Jan – 18 Jan)". */
function busy(id: string): string {
  const { start, end } = draft;
  if (!start || !end) return "";
  const text = others(id).filter((o) => o.start <= end && o.end >= start).map((o) => `${o.where} (${days(o.start, o.end)})`).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const warning = (m: TeamRow) => (WRITING_ROLES.includes(m.role) ? busy(m.id) : "");
const people = computed(() => {
  const dated = !!draft.start && !!draft.end;
  const all = (plan.value?.people ?? []).filter((p) => worksForCustomer(p, engagement.value?.customer?.id ?? null)).map((p) => ({ ...p, group: p.role, busy: busy(p.id) }));
  // Per role, whoever is free comes first. The roles keep the order they came in.
  const order = [...new Set(all.map((p) => p.group))];
  return all
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || Number(!!a.busy) - Number(!!b.busy))
    .map((p) => ({ ...p, note: [p.busy || (dated ? "Free on these days" : p.title), p.vendor].filter(Boolean).join(" · ") }));
});
const engagementOptions = computed(() => (plan.value?.engagements ?? []).map((e) => ({ value: e.id, label: `${e.code} ${e.title}`, description: e.start && e.end ? days(e.start, e.end) : "No dates yet" })));

const saving = ref(false);
async function save() {
  const e = engagement.value;
  if (!e || !changed.value || datesWrong.value || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    await api(`/api/engagements/${e.id}/team`, {
      method: "PUT",
      quiet: true,
      body: { members: draft.team.map((m) => ({ userId: m.id, role: m.role })), known: roles(e.team), ...(newDates.value && { dates: { start: draft.start || null, end: draft.end || null } }) },
    });
    toast.success(`${e.code} saved`);
    emit("saved");
    open.value = false;
  } catch (x) {
    error.value = errorMessage(x);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="person ? `Assign ${person.name}` : 'Assign testers'" :description="props.engagement && engagement ? `${engagement.code} ${engagement.title}` : 'Choose the engagement, team and dates.'" size="lg">
    <LoadingText v-if="!plan && !error" />
    <form v-else class="flex flex-col gap-4" @submit.prevent="save">
      <template v-if="plan">
        <p v-if="!plan.engagements.length" class="text-sm text-muted">There are no open engagements you can manage. Ask the engagement lead or a security lead.</p>
        <Select v-else-if="!props.engagement" v-model="chosen" label="Engagement" :options="engagementOptions" placeholder="Choose an engagement" />
        <template v-if="engagement">
          <DatePicker v-model="draft.start" v-model:end="draft.end" range label="Testing window" :taken="taken" :error="datesWrong ? 'The end date is before the start date.' : null" />
          <fieldset>
            <legend class="sk-label mb-1.5">Team</legend>
            <EngTeamEditor v-model="draft.team" :people="people" :warning="warning" can-edit />
          </fieldset>
        </template>
      </template>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" :loading="saving" :disabled="!changed || datesWrong || !draft.team.some((m) => m.role === 'lead')" @click="save">Save</Button>
    </template>
  </Dialog>
</template>
