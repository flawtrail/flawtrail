<script setup lang="ts">
import { askStateMeta } from "@flawtrail/core";
import { Badge, Button, Dialog, ErrorText, Icon } from "@flawtrail/ui";

// A test somebody asked for, as they follow it: where it stands, what the
// security team wants to know, and the days once it is planned.
const route = useRoute();
const id = computed(() => String(route.params.id));
const { data, error, refresh } = await useFetch<AskDetail>(() => `/api/test-requests/${id.value}`, { key: `ask-${id.value}` });
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 404, statusMessage: error.value.statusMessage });
const r = computed(() => data.value!);
useHead({ title: () => r.value.title });
const { load: loadWaiting } = useWaiting();
const state = computed(() => askStateMeta(r.value.state, "asker"));

const days = computed(() => daysOf(r.value.engagement?.start ?? null, r.value.engagement?.end ?? null));
const news = computed(() => {
  const x = r.value;
  switch (x.state) {
    case "draft":
      return "Nobody else has seen this. Go on with it, and send it when it is done.";
    case "waiting":
      return "The security team has it. You get an email when they plan it, or have a question.";
    case "question":
      return "The security team has a question. They go on when you have answered it.";
    case "declined":
      return `The security team can't do this test${x.decidedBy ? `. ${x.decidedBy} wrote why:` : ":"}`;
    case "withdrawn":
      return "You withdrew this request.";
    default:
      if (x.engagement?.status === "cancelled") return "This test was planned, and cancelled since. Ask the lead why, or ask for another.";
      if (x.engagement?.deliveredAt) return "The test is done, and its report was delivered.";
      return days.value ? `The test is planned for ${days.value}.` : "The test is planned. The days aren't set yet.";
  }
});

const withdrawing = ref(false);
const busy = ref(false);
const problem = ref<string | null>(null);
async function said() {
  await Promise.all([refresh(), loadWaiting()]);
}
async function withdraw() {
  busy.value = true;
  problem.value = null;
  try {
    if (r.value.state === "draft") {
      await api(`/api/test-requests/${id.value}`, { method: "DELETE", quiet: true });
      toast.success("Draft deleted");
      await navigateTo("/engagements?status=asked");
      return;
    }
    await api(`/api/test-requests/${id.value}/withdraw`, { method: "POST", quiet: true });
    withdrawing.value = false;
    toast.success("Withdrawn");
    await said();
  } catch (e) {
    problem.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <PageBody width="xl">
    <NuxtLink to="/engagements?status=asked" class="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><Icon name="chevron-left" :size="15" />Asked for</NuxtLink>
    <PageHeader :title="r.title" :description="r.sentAt ? `Asked for ${formatDate(r.sentAt, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'A draft'">
      <Button v-if="r.state === 'draft' && r.sides.mine" variant="ghost" @click="withdrawing = true">Delete the draft</Button>
      <Button v-if="r.state === 'draft' && r.sides.mine" variant="primary" @click="navigateTo(`/ask?request=${r.id}`)">Go on with it</Button>
      <Button v-if="r.can.withdraw" variant="ghost" @click="withdrawing = true">Withdraw</Button>
      <Button v-if="r.can.change" variant="secondary" icon="pencil-line" @click="navigateTo(`/ask?request=${r.id}`)">Change it</Button>
    </PageHeader>

    <div class="sk-card max-w-4xl overflow-hidden">
      <section class="flex flex-col items-start gap-3 p-5 sm:p-6" aria-label="Where it stands">
        <Badge :tone="state.tone">{{ state.label }}</Badge>
        <p class="text-sm text-ink">{{ news }}</p>
        <p v-if="r.reason" class="whitespace-pre-line text-sm text-ink-2 [overflow-wrap:anywhere]">{{ r.reason }}</p>
        <p v-if="r.engagement?.lead" class="text-sm text-muted"><PersonCard :person="r.engagement.lead" class="text-ink-2 hover:underline">{{ r.engagement.lead.name }}</PersonCard> leads the test.</p>
        <Button v-if="r.engagement?.id" variant="secondary" icon="layers" @click="navigateTo(`/engagements/${r.engagement.id}`)">Open {{ r.engagement.code }}</Button>
        <p v-else-if="r.engagement && r.engagement.status !== 'cancelled'" class="text-xs text-muted">You can open the engagement once its report is delivered.</p>
      </section>
      <section v-if="r.messages.length || r.can.answer" class="border-t border-line p-5 sm:p-6" aria-labelledby="ask-talk">
        <h2 id="ask-talk" class="mb-3 text-sm font-semibold text-ink">Questions and answers</h2>
        <AskTalk :id="r.id" :messages="r.messages" :write="r.can.answer ? 'asker' : null" @said="said" />
      </section>
      <section class="border-t border-line p-5 sm:p-6" aria-labelledby="ask-facts">
        <h2 id="ask-facts" class="mb-3 text-sm font-semibold text-ink">{{ r.sides.mine ? "What you asked for" : "What was asked for" }}</h2>
        <AskFacts :ask="r" />
      </section>
    </div>

    <Dialog v-model:open="withdrawing" size="sm" :title="r.state === 'draft' ? 'Delete this draft' : 'Withdraw this request'" :description="r.state === 'draft' ? 'What you wrote is gone then.' : 'The security team stops planning it. You can ask again later.'">
      <ErrorText v-if="problem">{{ problem }}</ErrorText>
      <template #footer>
        <Button variant="ghost" @click="withdrawing = false">Keep it</Button>
        <Button variant="danger" :loading="busy" @click="withdraw">{{ r.state === "draft" ? "Delete" : "Withdraw" }}</Button>
      </template>
    </Dialog>
  </PageBody>
</template>
