<script setup lang="ts">
import { ASK_KINDS, ASK_KIND_KEYS, ASK_PLACES, ASK_PLACE_KEYS, askedKindText, everyMonths, type AskKind, type AskPlace } from "@flawtrail/core";
import { Button, Checkbox, DatePicker, ErrorText, Field, Icon, Segmented, TextArea, TextField } from "@flawtrail/ui";
import { useDebounceFn } from "@vueuse/core";

// The form to ask for a test, also filled in from the last one. What somebody
// writes is kept as a draft of theirs while they write, so nothing is lost when
// the window closes. What was sent already changes only when they send it again.
const props = defineProps<{ form: AskFormData; preview?: boolean }>();
const emit = defineEmits<{ /** A draft was kept under this id. */ kept: [id: string] }>();
const { atCustomer } = useMe();

const v = reactive<AskValues>(structuredClone(toRaw(props.form.values)));
const contact = ref(props.form.contact);
watch(contact, (c) => (v.contactId = c?.id ?? null));
const questions = ref(props.form.questions);
v.answers = withAnswers(questions.value, v.answers);
const id = ref(props.form.id);
const sent = computed(() => !!props.form.state && props.form.state !== "draft");
const last = props.form.last;

const systems = computed(() => props.form.systems);
const customer = computed(() => (atCustomer.value ? undefined : (systems.value.find((s) => s.id === v.systemIds[0])?.customerId ?? OWN_CUSTOMER)));
const kindOptions = ASK_KIND_KEYS.map((k) => ({ value: k as string, label: ASK_KINDS[k].label }));
const placeOptions = ASK_PLACE_KEYS.map((p) => ({ value: p as string, label: ASK_PLACES[p].label }));
const kind = computed({ get: () => v.kind || undefined, set: (k) => (v.kind = (k ?? "") as AskKind) });
const place = computed({ get: () => v.place || undefined, set: (p) => (v.place = (p ?? "") as AskPlace) });

// ── The same as last time ──
// Only what is known from then can be the same. The rest is asked as in a new form.
const answered = computed(() => questions.value.length > 0 && questions.value.every((q) => !q.required || v.answers.some((a) => a.id === q.id && a.answer)));
const known = { kind: !!last && !!v.kind && !!v.place, scope: !!last && last.scope.in + last.scope.out > 0, contact: !!last && !!contact.value, answers: !!last && answered.value };
const same = reactive({ kind: known.kind, contact: known.contact, answers: known.answers });
const given = computed(() => v.answers.filter((a) => a.answer).map((a) => a.answer).join(". "));
const scopeText = computed(() => {
  if (!last) return "";
  const targets = plural(last.scope.in, "target");
  return last.scope.out ? `${targets}, ${last.scope.out} out of scope` : targets;
});
const foundText = computed(() => {
  if (!last) return "";
  const { total, fixed, open } = last.findings;
  if (!total) return "It found nothing that had to be fixed.";
  const findings = plural(total, "finding");
  if (!open) return `${findings}, and none of them is still open.`;
  return open === 1 ? `${findings}, ${fixed} fixed and 1 still open. The testers look at that one first.` : `${findings}, ${fixed} fixed and ${open} still open. The testers look at those first.`;
});

// ── Keeping it ──
const error = ref<string | null>(null);
const status = ref("");
const busy = ref<"send" | "keep" | null>(null);
const body = (send: boolean) => ({ ...v, readyFrom: v.readyFrom || null, neededBy: v.neededBy || null, answers: v.answers.filter((a) => a.answer), send });
const before = ref(JSON.stringify(body(false)));
const changed = computed(() => JSON.stringify(body(false)) !== before.value);
let saving: Promise<void> | null = null;

async function store(send: boolean, keepalive = false) {
  const now = JSON.stringify(body(false));
  const r = await api<{ id: string }>(id.value ? `/api/test-requests/${id.value}` : "/api/test-requests", { method: id.value ? "PUT" : "POST", body: body(send), quiet: true, keepalive });
  before.value = now;
  if (id.value !== r.id) {
    id.value = r.id;
    if (!send) emit("kept", r.id);
  }
}
/** Keeps the draft, one request at a time: the first one decides which draft it is. */
async function keep(keepalive = false) {
  if (saving) await saving;
  if (props.preview || sent.value || busy.value === "send" || !changed.value) return;
  saving = store(false, keepalive).then(
    () => void (status.value = "Saved as a draft. Only you can see it."),
    (e) => void (status.value = `Not saved. ${errorMessage(e)}`),
  );
  await saving;
  saving = null;
}
const soon = useDebounceFn(() => keep(), 1200);
watch(changed, (is) => is && (status.value = ""));
watch(() => JSON.stringify(v), () => void soon());
const hiding = () => document.visibilityState === "hidden" && void keep(true);
onMounted(() => document.addEventListener("visibilitychange", hiding));
onBeforeUnmount(() => document.removeEventListener("visibilitychange", hiding));
onBeforeRouteLeave(async () => {
  if (!sent.value) await keep();
});

async function keepNow() {
  busy.value = "keep";
  error.value = null;
  try {
    if (saving) await saving;
    await store(false);
    toast.success("Saved as a draft", { description: "It is under Engagements when you want to go on." });
    await navigateTo("/engagements?status=asked");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = null;
  }
}
async function send() {
  if (busy.value) return;
  error.value = null;
  busy.value = "send";
  try {
    if (saving) await saving;
    await store(true);
    toast.success(sent.value ? "Your changes are with the security team" : "Sent to the security team");
    await navigateTo(`/ask/${id.value}`);
  } catch (e) {
    error.value = errorMessage(e);
    // The organisation asks something else by now.
    if ((e as { statusCode?: number }).statusCode === 409) {
      const fresh = await api<AskFormData>("/api/test-requests/form", { quiet: true }).catch(() => null);
      if (fresh) {
        questions.value = fresh.questions;
        v.answers = withAnswers(fresh.questions, v.answers);
        same.answers = false;
      }
    }
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <form class="max-w-4xl" @submit.prevent="send">
    <div v-if="last" class="mb-5 flex gap-3 rounded-xl bg-accent-soft p-4 sm:px-5">
      <Icon name="rotate-ccw" :size="18" class="mt-0.5 shrink-0 text-accent" />
      <div class="min-w-0">
        <p class="text-sm font-semibold text-ink">Last tested {{ formatDate(last.deliveredAt, { day: "numeric", month: "long", year: "numeric" }) }}</p>
        <p class="mt-0.5 text-sm text-ink-2">{{ foundText }}</p>
      </div>
    </div>

    <div class="sk-card overflow-hidden">
      <template v-if="last">
        <AskSection title="What changed since then" help="Two or three sentences are enough.">
          <AskSystems v-if="last && (form.values.systemIds.length > 1 || v.newSystems.length || v.systemIds.length !== 1)" v-model="v.systemIds" v-model:names="v.newSystems" :systems="systems" label="Systems" />
          <TextArea v-model="v.worries" aria-label="What changed since then" :rows="3" autosize />
        </AskSection>
        <AskSection title="When" :help="form.months ? `Your organisation tests this system ${everyMonths(form.months).toLowerCase()}.` : 'The team may suggest other days.'">
          <div class="grid gap-4 sm:grid-cols-2">
            <DatePicker v-model="v.readyFrom" label="Ready from" />
            <DatePicker v-model="v.neededBy" label="Needed by" :min="v.readyFrom ?? undefined" />
          </div>
        </AskSection>
        <AskSection v-if="known.kind || known.scope || known.contact || known.answers" title="The same as last time" help="Take away what no longer fits.">
          <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Checkbox v-if="known.kind" v-model="same.kind" label="Kind of test" :help="askedKindText(form.values.kind, form.values.place)" />
            <Checkbox v-if="known.scope" v-model="v.sameScope" label="Scope" :help="scopeText" />
            <Checkbox v-if="known.contact" v-model="same.contact" label="Technical contact" :help="form.contact!.name" />
            <Checkbox v-if="known.answers" v-model="same.answers" :label="`Answers to ${form.organisation}`" :help="given" />
          </div>
          <p v-if="known.scope && !v.sameScope" class="text-sm text-muted">Write under “What changed since then” what is new and what is gone.</p>
        </AskSection>
        <AskSection v-if="!same.kind" title="Kind of test" help="So the right people test it.">
          <Segmented v-model="kind" :options="kindOptions" full aria-label="Kind of test" />
          <Field label="Where"><Segmented v-model="place" :options="placeOptions" full aria-label="Where" /></Field>
        </AskSection>
        <AskSection v-if="!same.contact" title="Getting in" help="So the testers can start on the first day.">
          <AskPerson v-model="contact" :customer="customer" label="Who can answer technical questions" help="They see the test as soon as it is planned." />
        </AskSection>
      </template>

      <template v-else>
        <AskSection title="What to test" help="One system, or a few that belong together.">
          <AskSystems v-model="v.systemIds" v-model:names="v.newSystems" :systems="systems" />
          <Field label="Kind of test"><Segmented v-model="kind" :options="kindOptions" full aria-label="Kind of test" /></Field>
          <TextArea v-model="v.worries" label="What is new or worries you?" :rows="3" autosize />
        </AskSection>
        <AskSection title="When" help="The team may suggest other days.">
          <div class="grid gap-4 sm:grid-cols-2">
            <DatePicker v-model="v.readyFrom" label="Ready from" />
            <DatePicker v-model="v.neededBy" label="Needed by" :min="v.readyFrom ?? undefined" />
          </div>
          <TextField v-if="v.neededBy || v.why" v-model="v.why" label="Why then?" placeholder="For example a launch, or a rule that sets the day" :maxlength="300" />
          <TextField v-model="v.notOn" label="Days you can't be tested" placeholder="For example 24 to 28 February, when we move servers" :maxlength="300" />
        </AskSection>
        <AskSection title="Getting in" help="So the testers can start on the first day.">
          <Field label="Where"><Segmented v-model="place" :options="placeOptions" full aria-label="Where" /></Field>
          <AskPerson v-model="contact" :customer="customer" label="Who can answer technical questions" help="They see the test as soon as it is planned." />
        </AskSection>
      </template>
      <AskSection v-if="questions.length && !same.answers" :title="`From ${form.organisation}`" :help="atCustomer ? 'They ask these about every test.' : 'Your organisation asks everybody these.'">
        <AskQuestions v-model="v.answers" :questions="questions" />
      </AskSection>
    </div>

    <ErrorText v-if="error" class="mt-4">{{ error }}</ErrorText>
    <div v-if="preview" class="mt-5 text-sm text-muted">This is how the form looks. Nothing is sent from here.</div>
    <div v-else class="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button type="submit" variant="primary" size="md" :loading="busy === 'send'">{{ sent ? "Send the changes" : "Send to the security team" }}</Button>
      <Button v-if="!sent" variant="ghost" size="md" :loading="busy === 'keep'" @click="keepNow">Save for later</Button>
      <Button v-else variant="ghost" size="md" @click="navigateTo(`/ask/${id}`)">Cancel</Button>
      <p v-if="status" class="text-xs text-muted" role="status">{{ status }}</p>
    </div>
  </form>
</template>
