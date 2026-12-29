<script setup lang="ts">
import { Segmented } from "@flawtrail/ui";

// The journal of an engagement: notes in people's own words, what is still worth a
// look, and the log of what was run against which target.
const { engagement: e } = useEngagement();
useHead({ title: () => `Journal: ${e.value.code}` });

const route = useRoute();
const router = useRouter();
const view = computed({
  get: () => (route.query.view === "log" || route.query.view === "leads" ? route.query.view : "notes"),
  set: (v) => void router.replace({ query: v === "notes" ? {} : { view: v } }),
});
</script>

<template>
  <PageBody>
    <Segmented
      v-model="view"
      class="mb-5 max-sm:w-full"
      aria-label="Part of the journal"
      :options="[
        { value: 'notes', label: 'Notes', icon: 'notebook-pen' },
        { value: 'leads', label: 'Leads', icon: 'lightbulb', count: e.counts.openLeads },
        { value: 'log', label: 'Activity log', icon: 'scroll-text' },
      ]"
    />
    <EngActivityLog v-if="view === 'log'" />
    <EngNotes v-else :key="view" :leads="view === 'leads'" />
  </PageBody>
</template>
