<script setup lang="ts">
import { askedKindText, type AskAnswer } from "@flawtrail/core";

// What somebody asked for, as a list of facts. The page adds its own at the end.
defineProps<{
  ask: {
    newSystems?: string[];
    kind: string;
    place: string;
    worries: string;
    readyFrom: string | null;
    neededBy: string | null;
    why: string;
    notOn: string;
    contact: { id: string; name: string } | null;
    answers: AskAnswer[];
  };
}>();
</script>

<template>
  <dl class="facts">
    <template v-if="askedKindText(ask.kind, ask.place)">
      <dt>Type of test</dt>
      <dd>{{ askedKindText(ask.kind, ask.place) }}</dd>
    </template>
    <template v-if="ask.newSystems?.length">
      <dt>Not in Flawtrail yet</dt>
      <dd>{{ ask.newSystems.join(", ") }}</dd>
    </template>
    <template v-if="ask.worries">
      <dt>Changes and concerns</dt>
      <dd class="whitespace-pre-line">{{ ask.worries }}</dd>
    </template>
    <template v-if="wishedFor(ask)">
      <dt>Dates</dt>
      <dd>{{ wishedFor(ask) }}</dd>
    </template>
    <template v-if="ask.why">
      <dt>Reason for the dates</dt>
      <dd>{{ ask.why }}</dd>
    </template>
    <template v-if="ask.notOn">
      <dt>Not possible on</dt>
      <dd>{{ ask.notOn }}</dd>
    </template>
    <template v-if="ask.contact">
      <dt>Technical contact</dt>
      <dd><PersonCard :person="ask.contact" class="hover:underline">{{ ask.contact.name }}</PersonCard></dd>
    </template>
    <template v-for="a in ask.answers" :key="a.id">
      <dt>{{ a.question }}</dt>
      <dd class="whitespace-pre-line">{{ a.answer }}</dd>
    </template>
    <slot />
  </dl>
</template>

<style scoped>
.facts {
  display: grid;
  grid-template-columns: minmax(0, 10rem) minmax(0, 1fr);
  gap: 0.75rem 1.25rem;
  font-size: 0.8125rem;
  line-height: 1.5;
}
.facts :deep(dt), .facts dt { color: var(--sk-muted); overflow-wrap: anywhere; }
.facts :deep(dd), .facts dd { color: var(--sk-ink); overflow-wrap: anywhere; }
@media (max-width: 639px) {
  .facts { grid-template-columns: minmax(0, 1fr); gap: 0.125rem; }
  .facts :deep(dd), .facts dd { margin-bottom: 0.625rem; }
}
</style>
