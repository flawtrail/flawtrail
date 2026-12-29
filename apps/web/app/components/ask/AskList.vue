<script setup lang="ts">
import { Badge, Button, EmptyState, Sheet, Spinner } from "@flawtrail/ui";

// Tests people ask for, under Engagements. Whoever plans tests has a list with
// the request beside it, on a phone in a sheet. Whoever asked sees their own,
// each on a page of its own.
const props = defineProps<{ side: "team" | "asker" }>();
const route = useRoute();
const router = useRouter();
const { me } = useMe();
const { load: loadWaiting } = useWaiting();
const team = props.side === "team";
const decided = ref(false);

interface Page { items: AskItem[]; total: number }
const none = () => ({ items: [], total: 0 });
const [asked, mine] = await Promise.all([
  useFetch<Page>("/api/test-requests", { key: `asks-${props.side}`, query: { side: team ? "team" : "mine", decided: computed(() => (decided.value ? "1" : undefined)) }, default: none }),
  // Whoever plans tests can ask for one too. What they haven't sent yet is only theirs.
  useFetch<Page>("/api/test-requests", { key: "asks-drafts", query: { side: "mine" }, default: none, immediate: team }),
]);
const { data, error, refresh, pending } = canFail(asked);
const { data: own, refresh: refreshOwn } = canFail(mine);
const drafts = computed(() => (team && !decided.value ? own.value.items.filter((r) => r.state === "draft") : []));
const items = computed(() => [...drafts.value, ...data.value.items]);
const other = computed(() => (decided.value ? "Show open requests" : team ? "Show planned and declined" : "Show closed requests"));
const sideOf = (r: AskItem) => (r.state === "draft" ? "asker" : props.side);

// ── The one beside the list ──
const linked = typeof route.query.ask === "string" ? route.query.ask : null;
const current = ref<string | null>(linked ?? data.value.items[0]?.id ?? null);
const request = useRequestFetch();
const { data: detail, refresh: refreshDetail, status } = await useAsyncData(
  `ask-preview-${props.side}`,
  async () => {
    if (!team || !current.value) return null;
    return request<AskDetail>(`/api/test-requests/${current.value}`).catch((e) => {
      if (e.statusCode === 404) return null;
      throw e;
    });
  },
  { watch: [current] },
);
const sheet = ref(false);
const narrow = () => window.matchMedia("(max-width: 1023px)").matches;
onMounted(() => {
  if (linked && detail.value && narrow()) sheet.value = true;
});
function open(r: AskItem) {
  if (r.state === "draft") return navigateTo(`/ask?request=${r.id}`);
  if (!team) return navigateTo(`/ask/${r.id}`);
  current.value = r.id;
  void router.replace({ query: { ...route.query, ask: r.id } });
  if (narrow()) sheet.value = true;
}
watch(decided, async () => {
  await asked.refresh();
  current.value = data.value.items[0]?.id ?? null;
});
async function changed() {
  await Promise.all([refresh(), refreshDetail(), refreshOwn(), loadWaiting()]);
}
async function planned(e: { id: string; code: string }) {
  toast.success(`Planned as ${e.code}`);
  void loadWaiting();
  await navigateTo(`/engagements/${e.id}`);
}
const who = (r: AskItem) => [...(r.mine ? [] : [r.askedBy, r.customer?.name]), timeAgo(r.sentAt ?? r.updatedAt)].filter(Boolean).join(", ");
</script>

<template>
  <div>
    <div v-if="items.length" class="grid items-start gap-5 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]" :class="!team && 'lg:!grid-cols-[minmax(0,46rem)]'">
      <div>
        <ul class="sk-card overflow-hidden" :aria-busy="pending" :aria-label="team ? 'Test requests' : 'Your test requests'">
          <li v-for="r in items" :key="r.id" class="border-t border-line first:border-t-0">
            <button
              type="button"
              :data-ask="r.id"
              :aria-current="team && r.id === current ? 'true' : undefined"
              :class="['flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent', team && r.id === current && 'lg:bg-accent-soft']"
              @click="open(r)"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ r.title || "No system chosen" }}</span>
                <span class="mt-0.5 block text-xs text-muted">{{ who(r) }}</span>
                <span v-if="askLine(r, sideOf(r))" class="mt-1 line-clamp-2 text-xs text-ink-2 [overflow-wrap:anywhere]">{{ askLine(r, sideOf(r)) }}</span>
              </span>
              <Badge :tone="askState(r.state, sideOf(r), r.news).tone" :class="team && r.id === current && 'lg:bg-panel'">{{ askState(r.state, sideOf(r), r.news).label }}</Badge>
            </button>
          </li>
        </ul>
        <Button variant="ghost" class="mt-2" @click="decided = !decided">{{ other }}</Button>
      </div>
      <div v-if="team" class="sk-card hidden min-h-40 overflow-hidden lg:block">
        <AskPreview v-if="detail" :key="detail.id" :ask="detail" @changed="changed" @planned="planned" />
        <div v-else-if="status === 'pending'" class="grid h-40 place-items-center"><Spinner /></div>
        <LoadFailed v-else-if="status === 'error'" title="Couldn't load the request" :again="refreshDetail" compact />
        <p v-else class="p-6 text-sm text-muted">Select a request.</p>
      </div>
    </div>
    <LoadFailed v-else-if="error" title="Couldn't load the test requests" :again="refresh" />
    <EmptyState
      v-else-if="!pending"
      icon="clipboard"
      :title="decided ? 'No closed requests' : team ? 'No open test requests' : 'No test requests yet'"
      :description="team ? 'When somebody requests a test, you plan it here.' : 'Tell the security team what you need tested, and track the request here.'"
    >
      <Button v-if="me?.asking?.may && !team" variant="primary" icon="plus" @click="navigateTo('/ask')">Request a test</Button>
      <Button variant="ghost" @click="decided = !decided">{{ other }}</Button>
    </EmptyState>

    <Sheet v-if="team" v-model:open="sheet" side="bottom" title="Test request">
      <div class="sk-scroll max-h-[80vh] overflow-y-auto">
        <AskPreview v-if="detail" :key="detail.id" :ask="detail" @changed="((sheet = false), changed())" @planned="planned" />
      </div>
    </Sheet>
  </div>
</template>
