<script setup lang="ts">
import { Icon } from "@flawtrail/ui";

// What somebody asked for when this engagement was planned, in their own words.
// Only the team sees it, and it never becomes a part of the report.
const props = defineProps<{ asked: NonNullable<EngagementDetail["asked"]> }>();
const open = ref(false);
const title = computed(() => (props.asked.askedBy ? `What ${props.asked.askedBy.name} asked for` : "What was asked for"));
</script>

<template>
  <section aria-labelledby="ov-asked">
    <h2 id="ov-asked" class="mb-3 text-sm font-semibold text-ink">{{ title }}</h2>
    <AskFacts :ask="asked" />
    <template v-if="asked.messages.length">
      <button type="button" class="sk-action mt-3" :aria-expanded="open" @click="open = !open">
        {{ open ? "Hide the questions and answers" : "Show the questions and answers" }}<Icon name="chevron-down" :size="14" :class="open && 'rotate-180'" />
      </button>
      <dl v-if="open" class="mt-3 flex flex-col gap-3 text-sm">
        <div v-for="m in asked.messages" :key="m.id">
          <dt class="text-xs text-muted">{{ m.from === "team" ? "Security team" : (asked.askedBy?.name ?? "Whoever asked") }}, <time :datetime="m.at">{{ timeAgo(m.at) }}</time></dt>
          <dd class="whitespace-pre-line text-ink [overflow-wrap:anywhere]">{{ m.text }}</dd>
        </div>
      </dl>
    </template>
  </section>
</template>
