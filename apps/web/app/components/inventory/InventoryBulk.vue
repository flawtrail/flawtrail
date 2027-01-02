<script setup lang="ts">
import { Button, toast } from "@flawtrail/ui";
import type { BulkState } from "~~/server/utils/inventory/targets";

// Changes to a great many assets that the worker still works on: how far it is, and a way to stop it.
const props = defineProps<{ jobs: BulkState[] }>();
const emit = defineEmits<{ /** One of them ended, so the lists show something else now. */ ended: [] }>();
const jobs = ref(props.jobs);
watch(() => props.jobs, (now) => ((jobs.value = now), void follow()));

const what = (j: BulkState) => ("state" in j.change ? (j.change.state === "active" ? "restoring" : "archiving") : "tagging");
const share = (j: BulkState) => Math.floor((j.done / j.total) * 100);

function tell(now: BulkState) {
  if (jobs.value.every((j) => j.id !== now.id)) return;
  if (now.state === "working") return void (jobs.value = jobs.value.map((j) => (j.id === now.id ? now : j)));
  jobs.value = jobs.value.filter((j) => j.id !== now.id);
  if (now.state === "failed") toast.error($t("inventory.bulk.failed", { done: formatNumber(now.done), total: formatNumber(now.total) }));
  else toast.success($t(now.state === "stopped" ? "inventory.bulk.stopped" : "inventory.bulk.done", { count: now.done }));
  emit("ended");
}
const path = (id: string) => `/api/inventory/bulk/${id}`;
let [here, following] = [false, false];
async function follow() {
  if (following) return;
  following = true;
  while (here && jobs.value.length) {
    // Once without an answer is no reason to stop asking.
    const now = await Promise.all(jobs.value.map((j) => api<BulkState>(path(j.id), { quiet: true }).catch(() => null)));
    for (const j of now) if (here && j) tell(j);
    await new Promise((r) => setTimeout(r, 1000));
  }
  following = false;
}
onMounted(() => ((here = true), void follow()));
onBeforeUnmount(() => (here = false));

const stopping = ref("");
async function stop(id: string) {
  stopping.value = id;
  await api<BulkState>(path(id), { method: "DELETE" }).then(tell, () => undefined);
  stopping.value = "";
}
</script>

<template>
  <ul v-if="jobs.length" class="mb-4 space-y-2">
    <li v-for="j in jobs" :key="j.id" class="sk-card flex items-center gap-4 px-4 py-3">
      <div class="min-w-0 flex-1">
        <p class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
          <span class="font-medium text-ink">{{ $t(`inventory.bulk.${what(j)}`, { count: j.total }) }}</span>
          <span class="text-muted tabular-nums">{{ $t("inventory.bulk.far", { done: formatNumber(j.done), total: formatNumber(j.total) }) }}</span>
        </p>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" :aria-valuenow="share(j)" aria-valuemin="0" aria-valuemax="100" :aria-label="$t(`inventory.bulk.${what(j)}`, { count: j.total })"><div class="h-full rounded-full bg-accent transition-[width]" :style="{ width: `${share(j)}%` }" /></div>
        <p class="mt-1.5 text-xs text-muted">{{ $t("inventory.bulk.leave") }}</p>
      </div>
      <Button size="sm" :loading="stopping === j.id" @click="stop(j.id)">{{ $t("inventory.bulk.stop") }}</Button>
    </li>
  </ul>
</template>
