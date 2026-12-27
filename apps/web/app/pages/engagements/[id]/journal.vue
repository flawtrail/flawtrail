<script setup lang="ts">
import { Segmented } from "@flawtrail/ui";

// The journal of an engagement: notes in people's own words, and the log of what
// was run against which target.
const { engagement: e } = useEngagement();
useHead({ title: () => `Journal: ${e.value.code}` });

const route = useRoute();
const router = useRouter();
const view = computed({
  get: () => (route.query.view === "log" ? "log" : "notes"),
  set: (v) => void router.replace({ query: v === "log" ? { view: "log" } : {} }),
});
</script>

<template>
  <PageBody :width="view === 'log' ? 'lg' : 'md'">
    <Segmented
      v-model="view"
      class="mb-5 max-sm:w-full"
      :options="[
        { value: 'notes', label: 'Notes', icon: 'notebook-pen' },
        { value: 'log', label: 'Activity log', icon: 'scroll-text' },
      ]"
    />
    <EngActivityLog v-if="view === 'log'" />
    <EngNotes v-else />
  </PageBody>
</template>
