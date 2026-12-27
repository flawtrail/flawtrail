<script setup lang="ts">
import { askStateMeta } from "@flawtrail/core";
import { Badge, Button, Dialog, ErrorText, TextArea } from "@flawtrail/ui";

// One request as the security team reads it: what is asked for, what was said
// about it, and planning it. They can ask back, or decline with a reason.
const props = defineProps<{ ask: AskDetail }>();
const emit = defineEmits<{ changed: []; planned: [engagement: { id: string; code: string }] }>();
const asking = ref(false);
const declining = ref(false);
const reason = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
watch(() => props.ask.id, () => (asking.value = false));
const state = computed(() => askStateMeta(props.ask.state, "team", props.ask.news));

const askedBy = computed(() => {
  const by = props.ask.askedBy;
  if (!by) return "Asked for by somebody who left";
  if (props.ask.customer) return `Asked for by ${by.name}, ${props.ask.customer.name}`;
  return by.owner ? `Asked for by ${by.name}, system owner` : `Asked for by ${by.name}`;
});
const stillOpen = computed(() => {
  const n = props.ask.before?.open ?? 0;
  return n === 1 ? "1 of its findings is still open." : n ? `${n} of its findings are still open.` : "None of its findings are still open.";
});
async function decline() {
  if (busy.value || !reason.value.trim()) return;
  busy.value = true;
  error.value = null;
  try {
    await api(`/api/test-requests/${props.ask.id}/decline`, { method: "POST", body: { reason: reason.value }, quiet: true });
    declining.value = false;
    reason.value = "";
    toast.success("Declined");
    emit("changed");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <article class="@container" :aria-label="ask.title">
    <header class="flex flex-wrap items-center gap-x-3 gap-y-3 p-5 sm:px-6">
      <div class="min-w-0 flex-1 basis-56">
        <h2 class="text-lg font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">{{ ask.title }}</h2>
        <p class="mt-0.5 text-sm text-muted">{{ askedBy }}</p>
      </div>
      <div v-if="ask.can.decide" class="flex items-center gap-2">
        <Button variant="ghost" size="md" @click="declining = true">Decline</Button>
        <Button variant="secondary" size="md" icon="message-circle" @click="asking = true">Ask a question</Button>
      </div>
      <Badge v-else :tone="state.tone">{{ state.label }}</Badge>
    </header>
    <section v-if="ask.messages.length || asking" class="border-t border-line p-5 sm:px-6" aria-label="Questions and answers">
      <AskTalk :id="ask.id" :messages="ask.messages" :write="asking ? 'team' : null" @said="((asking = false), emit('changed'))" @cancel="asking = false" />
    </section>
    <section class="border-t border-line p-5 sm:px-6" aria-label="What was asked for">
      <AskFacts :ask="ask">
        <template v-if="ask.before">
          <dt>Last tested</dt>
          <dd>{{ formatDate(ask.before.deliveredAt, { day: "numeric", month: "long", year: "numeric" }) }}, <NuxtLink :to="`/engagements/${ask.before.id}`" class="text-accent hover:underline">{{ ask.before.code }}</NuxtLink>. {{ stillOpen }}</dd>
        </template>
        <template v-if="ask.reason">
          <dt>Why it was declined</dt>
          <dd class="whitespace-pre-line">{{ ask.reason }}</dd>
        </template>
        <template v-if="ask.engagement">
          <dt>Planned</dt>
          <dd><template v-if="ask.engagement.start">{{ daysOf(ask.engagement.start, ask.engagement.end) }}, </template><NuxtLink v-if="ask.engagement.id" :to="`/engagements/${ask.engagement.id}`" class="text-accent hover:underline">{{ ask.engagement.code }}</NuxtLink></dd>
        </template>
      </AskFacts>
    </section>
    <section v-if="ask.can.decide" class="border-t border-line p-5 sm:px-6">
      <AskPlan :key="`${ask.id}-${ask.revision}`" :ask="ask" @planned="emit('planned', $event)" @stale="emit('changed')" />
    </section>

    <Dialog v-model:open="declining" size="sm" title="Decline this request" :description="ask.askedBy ? `${ask.askedBy.name} can read your reason.` : undefined">
      <TextArea v-model="reason" label="Why" placeholder="For example: this system is replaced in May. Ask for a test of the new one." :rows="3" autofocus @keydown.meta.enter="decline" @keydown.ctrl.enter="decline" />
      <ErrorText v-if="error" class="mt-3">{{ error }}</ErrorText>
      <template #footer>
        <Button variant="ghost" @click="declining = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!reason.trim()" @click="decline">Decline</Button>
      </template>
    </Dialog>
  </article>
</template>
