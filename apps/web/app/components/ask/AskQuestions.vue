<script setup lang="ts">
import { ASK_LIMITS, type AskAnswer, type AskQuestion } from "@flawtrail/core";
import { Select, TextArea, TextField } from "@flawtrail/ui";

// What the organisation asks of its own accord. An answer keeps the words of the
// question it was given to.
const props = defineProps<{ questions: AskQuestion[] }>();
const answers = defineModel<AskAnswer[]>({ required: true });
const answerTo = (q: AskQuestion) => answers.value.find((a) => a.id === q.id)?.answer ?? "";
const set = (q: AskQuestion, answer: string | number | null | undefined) => {
  answers.value = props.questions.map((x) => ({ id: x.id, question: x.question, answer: x.id === q.id ? String(answer ?? "") : answerTo(x) }));
};
/** Nobody has to answer: it says so. */
const label = (q: AskQuestion) => (q.required ? q.question : `${q.question} (optional)`);
</script>

<template>
  <template v-for="q in questions" :key="q.id">
    <Select v-if="q.type === 'choice'" :model-value="answerTo(q) || null" :label="label(q)" :options="q.options.map((o) => ({ value: o, label: o }))" placeholder="Choose an answer" @update:model-value="set(q, $event)" />
    <TextField v-else-if="q.type === 'short'" :model-value="answerTo(q)" :label="label(q)" :maxlength="ASK_LIMITS.line" @update:model-value="set(q, $event)" />
    <TextArea v-else :model-value="answerTo(q)" :label="label(q)" :rows="3" autosize @update:model-value="set(q, $event)" />
  </template>
</template>
