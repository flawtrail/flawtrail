<script setup lang="ts">
import { Button, ErrorText, TextArea } from "@flawtrail/ui";

// The questions of the security team about a request, and the answers. `write`:
// which side whoever reads it writes for right now, if any.
const props = defineProps<{ id: string; messages: AskDetail["messages"]; write: "team" | "asker" | null }>();
const emit = defineEmits<{ said: []; cancel: [] }>();
const text = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
const WORDS = {
  team: { label: "Your question", placeholder: "For example: can we use an account of our own?", button: "Send the question", done: "Your question is on its way" },
  asker: { label: "Your answer", placeholder: "", button: "Send the answer", done: "Your answer is with the security team" },
};
async function say() {
  if (!props.write || !text.value.trim() || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await api(`/api/test-requests/${props.id}/message`, { method: "POST", body: { from: props.write, text: text.value }, quiet: true });
    toast.success(WORDS[props.write].done);
    text.value = "";
    emit("said");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ol v-if="messages.length" class="flex flex-col gap-3">
      <li v-for="m in messages" :key="m.id" class="flex gap-2.5">
        <PersonAvatar :person="{ name: m.by || '?' }" :size="24" />
        <div class="min-w-0 flex-1">
          <p class="text-xs text-muted"><span class="font-medium text-ink-2">{{ m.by || "Somebody who left" }}</span> {{ m.from === "team" ? "asked" : "answered" }} <time :datetime="m.at" :title="fullDate(m.at)">{{ timeAgo(m.at) }}</time></p>
          <p class="mt-0.5 whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]">{{ m.text }}</p>
        </div>
      </li>
    </ol>
    <form v-if="write" class="flex flex-col gap-2" @submit.prevent="say">
      <TextArea v-model="text" :label="WORDS[write].label" :placeholder="WORDS[write].placeholder" :rows="3" autosize :autofocus="write === 'team'" @keydown.meta.enter="say" @keydown.ctrl.enter="say" />
      <ErrorText v-if="error">{{ error }}</ErrorText>
      <div class="flex gap-2">
        <Button type="submit" variant="primary" :loading="busy" :disabled="!text.trim()">{{ WORDS[write].button }}</Button>
        <Button v-if="write === 'team'" variant="ghost" @click="emit('cancel')">Cancel</Button>
      </div>
    </form>
  </div>
</template>
