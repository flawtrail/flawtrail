<script setup lang="ts">
import { Button, CodeSample, Icon, StatusMark, toast } from "@flawtrail/ui";

// What was sent to one webhook, newest first. Follows deliveries that are
// still on their way, so a test shows its outcome by itself.
const props = defineProps<{ webhookId: string; enabled: boolean }>();
const emit = defineEmits<{ settled: [] }>();

const items = ref<DeliveryItem[]>([]);
const next = ref<string | null>(null);
const state = ref<"loading" | "ready" | "error">("loading");
const openId = ref<string | null>(null);

type Page = { items: DeliveryItem[]; nextCursor: string | null };
const page = (cursor?: string) => api<Page>(`/api/webhooks/${props.webhookId}/deliveries`, { query: { cursor }, quiet: true });

/** Fetches the newest page and folds it into what is on screen. */
async function refresh() {
  const p = await page();
  const known = new Set(p.items.map((d) => d.id));
  const older = items.value.filter((d) => !known.has(d.id) && d.createdAt <= (p.items.at(-1)?.createdAt ?? ""));
  if (!older.length) next.value = p.nextCursor;
  const waiting = items.value.filter((d) => d.status === "queued").map((d) => d.id);
  items.value = [...p.items, ...older];
  if (items.value.some((d) => waiting.includes(d.id) && (d.status !== "queued" || d.error))) emit("settled");
}
async function first() {
  state.value = "loading";
  try {
    await refresh();
    state.value = "ready";
  } catch {
    state.value = "error";
  }
}
const loadingMore = ref(false);
async function more() {
  loadingMore.value = true;
  try {
    const p = await page(next.value!);
    items.value.push(...p.items);
    next.value = p.nextCursor;
  } catch (e) {
    toast.error(errorMessage(e));
  } finally {
    loadingMore.value = false;
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void first();
  timer = setInterval(() => {
    if (!document.hidden && items.value.some((d) => d.status === "queued")) refresh().catch(() => undefined);
  }, 2000);
});
onBeforeUnmount(() => clearInterval(timer));

async function resend(d: DeliveryItem) {
  await api(`/api/webhooks/${props.webhookId}/deliveries/${d.id}/resend`, { method: "POST" });
  await refresh();
}
async function copy(d: DeliveryItem) {
  try {
    await navigator.clipboard.writeText(JSON.stringify(d.payload, null, 2));
    toast.success("Payload copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the text and copy it by hand." });
  }
}
defineExpose({ refresh });
</script>

<template>
  <p v-if="state === 'loading'" class="text-sm text-muted" role="status">Loading…</p>
  <p v-else-if="state === 'error'" class="flex items-center gap-2 text-sm text-danger">The deliveries couldn't be loaded. <Button size="xs" variant="ghost" @click="first">Try again</Button></p>
  <p v-else-if="!items.length" class="text-sm text-muted">Nothing sent yet. Send a test event to see whether the receiver answers.</p>
  <template v-else>
    <ul class="divide-y divide-line border-y border-line">
      <li v-for="d in items" :key="d.id" :data-delivery="d.id">
        <button type="button" class="flex w-full items-center gap-3 px-1 py-2.5 text-left text-sm hover:bg-hover" :aria-expanded="openId === d.id" @click="openId = openId === d.id ? null : d.id">
          <Icon :name="openId === d.id ? 'chevron-down' : 'chevron-right'" :size="14" class="shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-ink">{{ eventName(d.event) }}</span>
          <span v-if="d.responseStatus" class="hidden font-mono text-xs text-muted sm:inline">{{ d.responseStatus }}</span>
          <StatusMark :tone="deliveryState(d).tone" :label="deliveryState(d).label" class="shrink-0 sm:w-28" />
          <time :datetime="d.createdAt" :title="fullDate(d.createdAt)" class="shrink-0 text-right sm:w-20 text-xs tabular-nums text-muted">{{ timeAgo(d.createdAt) }}</time>
        </button>
        <div v-if="openId === d.id" class="flex flex-col gap-3 pt-1 pr-1 pb-4 pl-7">
          <p v-if="d.error" class="text-sm text-ink-2 [overflow-wrap:anywhere]">{{ d.error }}</p>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>{{ plural(d.attempts, "attempt") }}</span>
            <span v-if="d.responseStatus" class="sm:hidden">Status {{ d.responseStatus }}</span>
            <span v-if="d.durationMs !== null">Took {{ d.durationMs < 1000 ? `${d.durationMs} ms` : `${(d.durationMs / 1000).toFixed(1)} s` }}</span>
            <span class="font-mono [overflow-wrap:anywhere]">{{ d.id }}</span>
          </p>
          <CodeSample class="max-h-64">{{ JSON.stringify(d.payload, null, 2) }}</CodeSample>
          <div class="flex gap-2">
            <Button size="sm" variant="secondary" icon="refresh-cw" :disabled="!enabled || d.status === 'queued'" @click="resend(d)">Send again</Button>
            <Button size="sm" variant="ghost" icon="copy" @click="copy(d)">Copy payload</Button>
          </div>
        </div>
      </li>
    </ul>
    <div v-if="next" class="flex justify-center pt-3">
      <Button size="sm" variant="secondary" :loading="loadingMore" @click="more">Load older deliveries</Button>
    </div>
  </template>
</template>
