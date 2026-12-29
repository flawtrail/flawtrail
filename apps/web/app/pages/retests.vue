<script setup lang="ts">
import { EmptyState, Icon } from "@flawtrail/ui";

// Fixes waiting for verification: the owners say they're done, a tester has
// to confirm. Oldest deadline first, with what the owner said they changed.

useHead({ title: "Retests" });
const { can } = useMe();
const { data, pending, error, refresh } = canFail(await useFetch("/api/findings", { query: { scope: "retest", sort: "due" } }));
const items = computed(() => data.value?.items ?? []);

const overdue = computed(() => items.value.filter((i) => i.overdue).length);
</script>

<template>
  <PageBody>
    <PageHeader title="Retests" description="Findings marked as fixed. Verify each fix and record the result.">
      <Button size="sm" variant="ghost" icon="refresh-cw" :loading="pending" @click="refresh()">Refresh</Button>
    </PageHeader>

    <EmptyState v-if="!can('retests.perform')" icon="repeat" title="Only testers can do retests" description="Ask a security lead to add you to an engagement as a tester or reviewer." />

    <template v-else-if="items.length">
      <p class="mb-3 text-sm text-ink-2">
        {{ plural(items.length, "fix", "fixes") }} to verify<template v-if="overdue">, <span class="font-medium text-danger">{{ overdue }} overdue</span></template>.
      </p>
      <ul class="sk-card divide-y divide-line overflow-hidden">
        <li v-for="i in items" :key="i.id" class="min-w-0">
          <NuxtLink
            :to="`/findings/${i.id}`"
            class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-4 outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
          >
            <SeverityBadge :severity="i.severity" variant="square" class="mt-0.5" />
            <span class="min-w-0">
              <span class="flex flex-col items-baseline gap-1">
                <RefTag :value="i.fullRef ?? i.ref" muted />
                <span class="text-base font-semibold tracking-tight text-ink">{{ i.title }}</span>
              </span>
              <span class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                <span v-if="i.system" class="inline-flex items-center gap-1.5"><Icon name="server" :size="12" />{{ i.system.name }}</span>
                <span v-if="i.retestRequest">
                  Requested {{ timeAgo(i.retestRequest.requestedAt) }}<template v-if="i.retestRequest.requestedBy"> by {{ i.retestRequest.requestedBy.name }}</template>
                </span>
                <span v-if="i.ticket" class="font-mono text-[0.71875rem]">{{ i.ticket }}</span>
                <DueDate class="sm:hidden" :due-at="i.dueAt" :status="i.status" />
              </span>
              <span v-if="i.retestRequest?.note" class="mt-2 block max-w-3xl border-l-2 border-line-strong pl-3 text-sm whitespace-pre-line text-ink-2">{{ i.retestRequest.note }}</span>
            </span>
            <span class="pl-2 max-sm:hidden"><DueDate :due-at="i.dueAt" :status="i.status" /></span>
          </NuxtLink>
        </li>
      </ul>
    </template>

    <LoadFailed v-else-if="error" title="Couldn't load the retests" :again="refresh" />
    <EmptyState v-else-if="!pending" icon="repeat" title="No retests waiting" description="When an owner requests a retest, the finding appears here with their note." />
  </PageBody>
</template>
