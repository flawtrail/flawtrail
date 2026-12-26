<script setup lang="ts">
import { NOTE_MAX } from "@flawtrail/core";
import { TextArea } from "@flawtrail/ui";
import { useDebounceFn } from "@vueuse/core";

// A few lines for oneself. Saved while they are written. The page hears every
// change at once, so what it shows is never older than what was typed.
const props = defineProps<{ data: WidgetOf<"note"> }>();
const emit = defineEmits<{ write: [note: string] }>();
const text = ref(props.data);
const error = ref("");
let kept = props.data;

async function save() {
  const note = text.value;
  if (note === kept) return;
  if (note.length > NOTE_MAX) return void (error.value = `That is ${plural(note.length - NOTE_MAX, "character")} too long to save.`);
  const before = kept;
  kept = note;
  try {
    await api("/api/home/note", { method: "PUT", quiet: true, body: { note } });
    error.value = "";
  } catch (e) {
    kept = before;
    error.value = `Not saved. ${errorMessage(e)}`;
  }
}
const soon = useDebounceFn(save, 800);
watch(text, (note) => {
  emit("write", note);
  void soon();
});
onBeforeUnmount(save);
</script>

<template>
  <HomeCard title="Note">
    <div class="px-5 pb-5" @focusout="save">
      <TextArea v-model="text" aria-label="Note" placeholder="Write something to remember. Only you can read it." :rows="5" autosize :error="error" />
    </div>
  </HomeCard>
</template>
