<script setup lang="ts">
import { Button } from "@flawtrail/ui";

// What an agent wants a plugin to do here, and what it would send. Nothing
// happens before somebody has read all of it.
const props = defineProps<{ asked: Pick<AskedRow, "id" | "title" | "button" | "text" | "askedBy" | "askedAt" | "answer">; /** With its own button. Off where one stands beside it. */ button?: boolean }>();
const emit = defineEmits<{ decided: [] }>();
const decide = () => void readFirst({ request: props.asked.id }).then((decided) => decided && emit("decided"));
</script>

<template>
  <div class="rounded-md bg-sunken px-3.5 py-3">
    <h3 class="text-sm font-medium text-ink">{{ asked.title }}</h3>
    <p class="mt-0.5 text-xs text-muted">Requested by {{ asked.askedBy }}, <time :datetime="asked.askedAt" :title="fullDate(asked.askedAt)">{{ timeAgo(asked.askedAt) }}</time></p>
    <p v-if="asked.text" class="mt-2 line-clamp-6 text-sm whitespace-pre-line text-ink-2">{{ asked.text }}</p>
    <p v-if="asked.answer" class="mt-2 text-xs text-warning">{{ asked.answer }}</p>
    <Button v-if="button" size="sm" variant="primary" class="mt-3" @click="decide">{{ askedButton(asked) }}</Button>
  </div>
</template>
