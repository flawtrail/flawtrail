<script setup lang="ts">
import { Button, EmptyState, Segmented } from "@flawtrail/ui";

// What agents want a plugin to do that leaves Flawtrail or can't be undone.
// Somebody reads it first, and says yes or no.
useHead({ title: "Requests" });
const route = useRoute();
const router = useRouter();

const show = ref<"waiting" | "decided">(route.query.show === "decided" ? "decided" : "waiting");
const { data, error, refresh } = canFail(await useFetch<AskedRow[]>("/api/requests", { query: { decided: computed(() => (show.value === "decided" ? "1" : undefined)) }, default: () => [] }));
watch(show, () => void router.replace({ query: show.value === "decided" ? { show: "decided" } : {} }));

const read = (id: string) => void readFirst({ request: id }).then((decided) => (decided ? refresh() : undefined));
onMounted(() => {
  if (typeof route.query.read !== "string") return;
  read(route.query.read);
  void router.replace({ query: { ...route.query, read: undefined } });
});
const place = (r: AskedRow) => (r.finding ? { to: `/findings/${r.finding.id}`, text: r.finding.title } : r.engagement ? { to: `/engagements/${r.engagement.id}`, text: r.engagement.title } : null);
</script>

<template>
  <PageBody width="lg">
    <PageHeader title="Requests" description="Actions from AI agents that need your approval, because they send data out of Flawtrail or can't be undone.">
      <Segmented v-model="show" aria-label="Requests to show" :options="[{ label: 'Pending', value: 'waiting' }, { label: 'Closed', value: 'decided' }]" />
    </PageHeader>
    <ul v-if="data.length" class="sk-card divide-y divide-line overflow-hidden">
      <li v-for="r in data" :key="r.id" class="flex flex-wrap items-start gap-x-4 gap-y-3 px-4 py-4 sm:flex-nowrap sm:px-5">
        <PluginIcon :plugin="r.plugin" :size="36" />
        <div class="min-w-0 flex-1 max-sm:basis-[calc(100%-3.25rem)]">
          <h2 class="font-medium text-ink">{{ r.title }}</h2>
          <p v-if="place(r)" class="text-sm text-ink-2 [overflow-wrap:anywhere]"><NuxtLink :to="place(r)!.to" class="hover:underline">{{ place(r)!.text }}</NuxtLink></p>
          <p class="mt-0.5 text-xs text-muted">
            <template v-if="r.state === 'waiting'">Requested by {{ r.askedBy }}, {{ timeAgo(r.askedAt) }}</template>
            <template v-else-if="r.state === 'cancelled'">Withdrawn by {{ r.askedBy }}, {{ timeAgo(r.decidedAt) }}</template>
            <template v-else>{{ r.state === "done" ? "Approved" : "Declined" }} by {{ r.decidedBy }}, requested by {{ r.askedBy }}, {{ timeAgo(r.decidedAt) }}</template>
          </p>
          <p v-if="r.state === 'waiting' && r.text" class="mt-2 line-clamp-3 max-w-prose text-sm whitespace-pre-line text-muted">{{ r.text }}</p>
          <p v-if="r.answer" :class="['mt-2 max-w-prose text-sm', r.state === 'waiting' ? 'text-warning' : 'text-muted']">{{ r.answer }}</p>
        </div>
        <Button v-if="r.state === 'waiting'" variant="secondary" class="max-sm:ml-13" @click="read(r.id)">{{ askedButton(r) }}</Button>
      </li>
    </ul>
    <LoadFailed v-else-if="error" title="Couldn't load the requests" :again="refresh" />
    <EmptyState v-else :icon="show === 'waiting' ? 'circle-check' : 'hand'" :title="show === 'waiting' ? 'No pending requests' : 'No closed requests'" description="When an agent uses a plugin that needs approval, the request appears here." />
  </PageBody>
</template>
