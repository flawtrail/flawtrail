<script setup lang="ts">
import { ASK_LIMITS, ASK_QUESTION_FOR, ASK_QUESTION_TYPES, askQuestionSchema, type AskQuestion } from "@flawtrail/core";
import { Button, Checkbox, Dialog, ErrorText, Select, TextArea, TextField } from "@flawtrail/ui";

// A question the organisation asks everybody who asks for a test.
const props = defineProps<{ question: AskQuestion | null; save: (q: AskQuestion) => Promise<void> }>();
const open = defineModel<boolean>("open", { default: false });
const form = reactive({ question: "", type: "short" as string, options: "", required: false, for: "everyone" as string });
const error = ref<string | null>(null);
const busy = ref(false);
watch(open, (is) => {
  if (!is) return;
  const q = props.question;
  Object.assign(form, { question: q?.question ?? "", type: q?.type ?? "short", options: q?.options.join("\n") ?? "", required: q?.required ?? false, for: q?.for ?? "everyone" });
  error.value = null;
});
const types = Object.entries(ASK_QUESTION_TYPES).map(([value, label]) => ({ value, label }));
const whom = Object.entries(ASK_QUESTION_FOR).map(([value, label]) => ({ value, label }));
async function submit() {
  if (busy.value) return;
  const made = askQuestionSchema.safeParse({
    id: props.question?.id ?? `q-${Math.random().toString(36).slice(2, 10)}`,
    question: form.question,
    type: form.type,
    options: form.type === "choice" ? form.options.split("\n").map((o) => o.trim()).filter(Boolean) : [],
    required: form.required,
    for: form.for,
  });
  if (!made.success) return void (error.value = made.error.issues[0]!.message);
  busy.value = true;
  error.value = null;
  try {
    await props.save(made.data);
    open.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="question ? 'Change the question' : 'Add a question'" :description="question ? 'Answers that were given already keep the old words.' : undefined">
    <form id="ask-question" class="flex flex-col gap-4" @submit.prevent="submit">
      <TextField v-model="form.question" label="Question" placeholder="Is there a rule that asks for this test?" :maxlength="200" autofocus />
      <div class="grid gap-4 sm:grid-cols-2">
        <Select v-model="form.type" label="Answer" :options="types" />
        <Select v-model="form.for" label="Who gets it" :options="whom" />
      </div>
      <TextArea v-if="form.type === 'choice'" v-model="form.options" label="Answers to choose from" :help="`One on each line, up to ${ASK_LIMITS.options}.`" :rows="4" autosize />
      <Checkbox v-model="form.required" label="Has to be answered" />
      <ErrorText v-if="error">{{ error }}</ErrorText>
    </form>
    <template #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button type="submit" form="ask-question" variant="primary" :loading="busy">{{ question ? "Save" : "Add the question" }}</Button>
    </template>
  </Dialog>
</template>
