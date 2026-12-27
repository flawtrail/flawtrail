<script setup lang="ts">
import { ASK_KINDS, ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META, awayText, isAskKind, type Away } from "@flawtrail/core";
import { Button, Checkbox, DatePicker, ErrorText, Icon, Popover, Select } from "@flawtrail/ui";

// Plan what somebody asked for: the days, who leads and who tests, and what comes
// along from the test before. This makes the engagement.
const props = defineProps<{ ask: AskDetail }>();
const emit = defineEmits<{ planned: [engagement: { id: string; code: string }]; stale: [] }>();

interface Plan {
  people: { id: string; name: string; title: string; vendor: string | null; role: string; customers: string[] | null }[];
  bookings: { personId: string; code: string; start: string; end: string }[];
  away: (Away & { personId: string })[];
}
const { user } = useMe();
const { data: ws, load } = useWorkspace();
const plan = ref<Plan | null>(null);
const error = ref<string | null>(null);
onMounted(async () => {
  try {
    [plan.value] = await Promise.all([api<Plan>("/api/planning", { quiet: true }), load()]);
  } catch (e) {
    error.value = errorMessage(e);
  }
});

const before = computed(() => props.ask.before);
const draft = reactive({
  type: (before.value && (props.ask.kind === "unsure" || !props.ask.kind) ? before.value.type : isAskKind(props.ask.kind) ? ASK_KINDS[props.ask.kind].type : "web_app") as string,
  start: "" as string | null,
  end: "" as string | null,
  lead: user.value?.id ?? null,
  testers: [] as string[],
  systems: [] as string[],
});
const bring = reactive({ scope: props.ask.sameScope, checklists: true, findings: true, theme: true });
const datesWrong = computed(() => !!draft.start && !!draft.end && draft.end < draft.start);

// ── Who, and who is free then ──
const customer = computed(() => props.ask.customer?.id ?? null);
const leads = computed(() => (ws.value?.people ?? []).filter((p) => worksForCustomer(p, customer.value)).map((p) => ({ value: p.id, label: p.name, description: [p.title, p.vendor].filter(Boolean).join(", ") })));
watch(leads, (list) => list.length && !list.some((l) => l.value === draft.lead) && (draft.lead = null));
const short = (d: string) => formatDate(d, { day: "numeric", month: "long" });
/** Where somebody else is during these days, the first one first. */
const busyOn = (id: string) => {
  const { start, end } = draft;
  if (!start || !end || !plan.value) return [];
  return [
    ...plan.value.bookings.filter((b) => b.personId === id).map((b) => ({ start: b.start, end: b.end, where: `on ${b.code}` })),
    ...plan.value.away.filter((a) => a.personId === id).map((a) => ({ start: a.start, end: a.end, where: awayText(a) })),
  ]
    .filter((o) => o.start <= end && o.end >= start)
    .sort((a, b) => (a.start < b.start ? -1 : 1));
};
/** "free", "free from 10 February" when only the beginning is taken, or where they are. */
function freeText(id: string): string {
  if (!draft.start || !draft.end) return "";
  const busy = busyOn(id);
  if (!busy.length) return "free";
  let until = "";
  for (const b of busy) if (b.start <= (until ? nextDay(until) : draft.start) && b.end > until) until = b.end;
  if (until && until < draft.end && !busy.some((b) => b.start > until)) return `free from ${short(nextDay(until))}`;
  return busy[0]!.where;
}
const nextDay = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);
const people = computed(() => (plan.value?.people ?? []).filter((p) => worksForCustomer(p, customer.value)));
const testers = computed(() => draft.testers.flatMap((id) => people.value.find((p) => p.id === id) ?? []).map((p) => ({ ...p, free: freeText(p.id), taken: busyOn(p.id).length > 0 })));
const adding = ref(false);
const others = computed(() => people.value.filter((p) => p.id !== draft.lead && !draft.testers.includes(p.id)).map((p) => ({ ...p, free: freeText(p.id), taken: busyOn(p.id).length > 0 })).sort((a, b) => Number(a.taken) - Number(b.taken)));
const say = (free: string) => free.charAt(0).toUpperCase() + free.slice(1);
/** For the calendar: when the people who test here aren't free. */
const taken = computed(() =>
  [draft.lead, ...draft.testers].flatMap((id) => {
    const p = people.value.find((x) => x.id === id);
    return p && plan.value
      ? [
          ...plan.value.bookings.filter((b) => b.personId === id).map((b) => ({ start: b.start, end: b.end, note: `${p.name} is on ${b.code}` })),
          ...plan.value.away.filter((a) => a.personId === id).map((a) => ({ start: a.start, end: a.end, note: `${p.name} is ${awayText(a)}` })),
        ]
      : [];
  }),
);

// ── What isn't in Flawtrail yet ──
const systems = computed(() => (ws.value?.systems ?? []).filter((s) => s.customerId === customer.value && !props.ask.systems.some((x) => x.id === s.id)));
const typeOptions = ENGAGEMENT_TYPES.map((t) => ({ value: t, label: ENGAGEMENT_TYPE_META[t].label, icon: ENGAGEMENT_TYPE_META[t].icon }));

// ── What comes along ──
const scopeText = computed(() => {
  const out = before.value?.scope.filter((s) => !s.inScope).length ?? 0;
  const targets = plural((before.value?.scope.length ?? 0) - out, "target");
  const text = out ? `${targets}, ${out} out of scope` : targets;
  return props.ask.sameScope ? text : `${text}. They say it no longer fits.`;
});
const checklistText = computed(() => `${before.value?.checklists.map((c) => c.name).join(", ")}, unticked`);

const busy = ref(false);
const first = computed(() => props.ask.askedBy?.name.split(" ")[0] ?? "");
async function save() {
  if (busy.value) return;
  error.value = null;
  if (!draft.start || !draft.end) return void (error.value = "Choose the days of the test.");
  if (!draft.lead) return void (error.value = "Choose who leads the test.");
  busy.value = true;
  try {
    const made = await api<{ id: string; code: string }>(`/api/test-requests/${props.ask.id}/plan`, {
      method: "POST",
      quiet: true,
      body: { revision: props.ask.revision, type: draft.type, startDate: draft.start, endDate: draft.end, leadId: draft.lead, testerIds: draft.testers, systemIds: draft.systems, bring: before.value ? bring : {} },
    });
    emit("planned", made);
  } catch (e) {
    error.value = errorMessage(e);
    if ((e as { statusCode?: number }).statusCode === 409) emit("stale");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="save">
    <h3 class="text-sm font-semibold text-ink">Plan it</h3>
    <div class="grid gap-4 @xl:grid-cols-2">
      <DatePicker v-model="draft.start" v-model:end="draft.end" range label="Test window" :taken="taken" :error="datesWrong ? 'Ends before it starts.' : null" />
      <Select v-model="draft.lead" label="Lead" :options="leads" placeholder="Choose the lead" />
      <Select v-model="draft.type" label="Type of test" :options="typeOptions" />
    </div>

    <div class="flex flex-col gap-1.5" role="group" aria-label="Testers">
      <span class="sk-label">Testers</span>
      <div class="flex flex-wrap items-center gap-2">
        <span v-for="t in testers" :key="t.id" class="inline-flex min-h-9 max-w-full items-center gap-2 rounded-md border border-line bg-panel pr-1.5 pl-2 text-sm text-ink">
          <PersonAvatar :person="t" :size="20" />
          <span class="min-w-0 [overflow-wrap:anywhere]">{{ t.free ? `${t.name}, ${t.free}` : t.name }}</span>
          <Icon v-if="t.taken" name="triangle-alert" :size="13" class="shrink-0 text-warning" />
          <button type="button" class="grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-hover hover:text-ink" :aria-label="`Take ${t.name} off the test`" @click="draft.testers = draft.testers.filter((id) => id !== t.id)"><Icon name="x" :size="14" /></button>
        </span>
        <Popover v-model:open="adding" content-class="w-80 p-2">
          <Button variant="secondary" icon="plus" class="max-sm:min-h-10">Add</Button>
          <template #content>
            <p v-if="!draft.start || !draft.end" class="px-2 pt-1 pb-2 text-xs text-muted">Choose the test window first to see who is free then.</p>
            <ul class="sk-scroll max-h-72 overflow-y-auto">
              <li v-for="p in others" :key="p.id">
                <button type="button" class="sk-item w-full" @click="((draft.testers = [...draft.testers, p.id]), (adding = false))">
                  <PersonAvatar :person="p" :size="22" />
                  <span class="min-w-0 flex-1 text-left">
                    <span class="block truncate text-sm">{{ p.name }}</span>
                    <span :class="['block truncate text-xs', p.taken ? 'text-warning' : 'text-muted']">{{ p.free ? say(p.free) : p.title }}</span>
                  </span>
                </button>
              </li>
              <li v-if="!others.length" class="px-2 py-2 text-sm text-muted">{{ plan ? "Nobody else can test this." : "Looking…" }}</li>
            </ul>
          </template>
        </Popover>
      </div>
    </div>

    <EngSystemPicker v-if="ask.newSystems.length" v-model="draft.systems" :systems="systems" label="Systems for what isn't in Flawtrail yet" help="Add a system first when there is none, so that its owner gets the findings." />

    <fieldset v-if="before">
      <legend class="sk-label mb-2">Bring along from {{ before.code }}</legend>
      <p v-if="before.locked" class="mb-3 text-xs text-muted">It is locked away, so its scope, checklists and findings can't come along. Somebody with its passphrase can open it first.</p>
      <div class="grid gap-x-6 gap-y-3 @xl:grid-cols-2">
        <Checkbox v-if="before.scope.length" v-model="bring.scope" label="Scope" :help="scopeText" />
        <Checkbox v-if="before.checklists.length" v-model="bring.checklists" label="Checklist" :help="checklistText" />
        <Checkbox v-if="before.open && !before.locked" v-model="bring.findings" label="Open findings" :help="`${before.open}, to look at first`" />
        <Checkbox v-if="before.theme" v-model="bring.theme" label="Report theme" :help="before.theme.name" />
      </div>
    </fieldset>

    <ErrorText v-if="error">{{ error }}</ErrorText>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button type="submit" variant="primary" size="md" :loading="busy" :disabled="datesWrong">Plan the test</Button>
      <p class="text-xs text-muted">{{ first && !ask.sides.mine ? `Makes the engagement, and tells ${first} the dates.` : "Makes the engagement." }}</p>
    </div>
  </form>
</template>
