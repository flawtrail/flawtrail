<script setup lang="ts">
import { Button, Checkbox, Dialog, EmptyState, Icon, Kbd, Segmented, Sheet, Spinner, TextArea } from "@flawtrail/ui";
import { onKeyStroke } from "@vueuse/core";
import type { InternalApi } from "nitropack/types";
import type { InboxDetail } from "~/components/inbox/InboxPreview.vue";

// The shared inbox: what people, agents and plugins found without knowing where it
// belongs. People who sort it give each report an engagement and a system, or
// dismiss it. Others follow what they reported themselves.

type Inbox = InternalApi["/api/inbox"]["get"];
type State = "waiting" | "accepted" | "dismissed";
const STATES: State[] = ["waiting", "accepted", "dismissed"];

const route = useRoute();
const router = useRouter();
const { can } = useMe();
const sorts = computed(() => can("inbox.triage"));
const name = computed(() => (sorts.value ? "Inbox" : "My reports"));
useHead({ title: () => name.value });

const state = ref<State>(STATES.find((s) => s === route.query.state) ?? "waiting");
const { data, refresh, pending } = await useFetch<Inbox>("/api/inbox", { key: "inbox", query: { state }, default: () => ({ items: [], counts: { waiting: 0, accepted: 0, dismissed: 0 }, canSort: false, canReport: false }) });
const items = computed(() => data.value.items);
const tabs = computed(() => STATES.map((s) => ({ value: s, label: `${s === "waiting" ? "Waiting" : s === "accepted" ? "Accepted" : "Dismissed"} ${data.value.counts[s] || ""}`.trim() })));

// ── Selection: the report in the preview, and the ticked ones ──
const linked = typeof route.query.item === "string" ? route.query.item : null;
const current = ref<string | null>(linked ?? items.value[0]?.id ?? null);
const checked = ref<string[]>([]);
const index = computed(() => items.value.findIndex((i) => i.id === current.value));
let last = 0;
watch(index, (i) => i >= 0 && (last = i));
watch(items, (list) => {
  checked.value = checked.value.filter((id) => list.some((i) => i.id === id));
  if (!list.some((i) => i.id === current.value)) current.value = list[Math.min(last, list.length - 1)]?.id ?? null;
});
const allChecked = computed({
  get: () => !!items.value.length && checked.value.length === items.value.length,
  set: (v: boolean) => (checked.value = v ? items.value.map((i) => i.id) : []),
});
function toggle(id: string, on: boolean) {
  checked.value = on ? [...checked.value, id] : checked.value.filter((x) => x !== id);
}
const ticks = computed(() => sorts.value && state.value === "waiting");
watch(state, () => {
  checked.value = [];
  void router.replace({ query: state.value === "waiting" ? {} : { state: state.value } });
});

// ── The preview ──
// The first one comes with the page.
const first = await useFetch<InboxDetail>(() => `/api/inbox/${encodeURIComponent(current.value ?? "")}`, { key: "inbox-first", immediate: !!current.value, watch: false });
const detail = ref<InboxDetail | null>(first.data.value ?? null);
const loadingDetail = ref(false);
const cannotOpen = (e: unknown) => toast.error("Couldn't open that report", { description: errorMessage(e) });
async function show(id: string | null) {
  if (!id) return void (detail.value = null);
  loadingDetail.value = detail.value?.id !== id;
  try {
    const d = await $fetch<InboxDetail>(`/api/inbox/${encodeURIComponent(id)}`);
    if (current.value === id) detail.value = d;
  } catch (e) {
    if (current.value === id) detail.value = null;
    cannotOpen(e);
  } finally {
    if (current.value === id) loadingDetail.value = false;
  }
}
watch(current, show);
const mobilePreview = ref(false);
const narrow = () => window.matchMedia("(max-width: 1023px)").matches;
onMounted(() => {
  if (first.error.value) cannotOpen(first.error.value);
  if (!linked) return;
  // A link opens the report wherever it is by now.
  if (detail.value && detail.value.state !== state.value) state.value = detail.value.state;
  else void router.replace({ query: { ...route.query, item: undefined } });
  if (detail.value && narrow()) mobilePreview.value = true;
});
function select(id: string) {
  current.value = id;
  if (narrow()) mobilePreview.value = true;
}

// ── Decisions ──
const busy = ref(false);
const targets = () => (checked.value.length ? items.value.filter((i) => checked.value.includes(i.id)) : detail.value ? [detail.value] : []);
const { counts } = useWaiting();
async function reload() {
  checked.value = [];
  mobilePreview.value = false;
  await refresh();
  if (sorts.value) counts.value = { ...counts.value, inbox: data.value.counts.waiting };
  // The same report again, when it is still in the list.
  await show(current.value);
}

// ── What was changed since it was first reported ──
const changesOpen = ref(false);
/** Somebody decided about reports that were changed after they opened them: nothing happened to those. */
async function changed(ids: string[]) {
  const names = ids.map((id) => items.value.find((i) => i.id === id)?.title ?? detail.value?.title ?? "");
  if (ids.length === 1) toast.warning($t("findings.changes.unread"), { description: $t("findings.changes.readFirst") });
  else toast.warning($t("findings.changes.skipped", { count: ids.length }), { description: new Intl.ListFormat(appLocale()).format(names) });
  await reload();
  current.value = ids[0]!;
  await show(ids[0]!);
  changesOpen.value = !!detail.value?.original;
}

const accepting = ref(false);
const acceptItems = ref<{ id: string; title: string; revision: number }[]>([]);
const guess = computed(() => (acceptItems.value.length === 1 && detail.value?.id === acceptItems.value[0]!.id ? detail.value : null));
function askAccept() {
  acceptItems.value = targets().map(({ id, title, revision }) => ({ id, title, revision }));
  accepting.value = acceptItems.value.length > 0;
}

const dismissing = ref(false);
const dismissItems = ref<{ id: string; revision: number }[]>([]);
const reason = ref("");
const error = ref("");
const withdraws = computed(() => !sorts.value);
function askDismiss() {
  dismissItems.value = targets().map(({ id, revision }) => ({ id, revision }));
  reason.value = "";
  error.value = "";
  dismissing.value = dismissItems.value.length > 0;
}
async function dismiss() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  let done = 0;
  const unread: string[] = [];
  try {
    for (const { id, revision } of dismissItems.value) {
      try {
        await api(`/api/inbox/${id}/dismiss`, { method: "POST", quiet: true, body: { reason: reason.value, revision } });
        done++;
      } catch (e) {
        if (unreadSince(e) === null) throw e;
        unread.push(id);
      }
    }
    dismissing.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
  if (done) toast.success(withdraws.value ? "Report withdrawn" : done === 1 ? "Report dismissed" : `Dismissed ${done} reports`);
  if (unread.length) await changed(unread);
  else if (done) await reload();
}
async function restore() {
  if (busy.value || !detail.value) return;
  busy.value = true;
  try {
    await api(`/api/inbox/${detail.value.id}/restore`, { method: "POST" });
    toast.success("Moved back to the inbox");
    await reload();
  } finally {
    busy.value = false;
  }
}

const creating = ref(false);
async function reported(id: string) {
  if (state.value !== "waiting") state.value = "waiting";
  await reload();
  current.value = id;
}

// ── Keyboard ──
function move(d: number) {
  if (!items.value.length) return;
  current.value = items.value[Math.max(0, Math.min(items.value.length - 1, index.value + d))]!.id;
  void nextTick(() => document.querySelector(`[data-report="${current.value}"]`)?.scrollIntoView({ block: "nearest" }));
}
onKeyStroke(true, (ev) => {
  if (keyTaken(ev)) return;
  const waiting = detail.value?.state === "waiting" || checked.value.length > 0;
  if (ev.key === "j" || ev.key === "ArrowDown") move(1);
  else if (ev.key === "k" || ev.key === "ArrowUp") move(-1);
  else if (ev.key === "c" && data.value.canReport) creating.value = true;
  else if (ev.key === "a" && sorts.value && waiting) askAccept();
  else if (ev.key === "d" && sorts.value && waiting) askDismiss();
  else if (ev.key === "x" && ticks.value && current.value) toggle(current.value, !checked.value.includes(current.value));
  else return;
  ev.preventDefault();
});
useCommandSource(() => (data.value.canReport ? [{ id: "new-report", label: "New finding", hint: "In an engagement or the inbox", icon: "plus", group: "Create", keywords: ["report", "vulnerability"], run: () => void (creating.value = true) }] : []));

const EMPTY = computed(() => ({
  waiting: sorts.value
    ? { title: "Inbox is empty", description: "Findings reported without an engagement appear here, from people, agents and plugins." }
    : { title: "No reports waiting", description: "Found a vulnerability but don't know which engagement it belongs to? Report it here and the team will triage it." },
  accepted: { title: "No accepted reports", description: "Reports that became findings are listed here, with a link to the finding." },
  dismissed: { title: "No dismissed reports", description: "Dismissed reports are kept here with the reason." },
})[state.value]);
</script>

<template>
  <div class="flex h-full flex-col">
    <header class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-4 py-4 sm:px-6 lg:px-6">
      <div class="min-w-0 flex-1">
        <h1 class="font-display text-[1.625rem] font-extrabold leading-tight tracking-[-0.04em] text-ink">{{ name }}</h1>
        <p class="mt-0.5 text-sm text-muted max-sm:hidden">{{ sorts ? "Findings reported without an engagement. Accept them into one, or dismiss them." : "Findings you reported without an engagement, and their status." }}</p>
      </div>
      <Button v-if="data.canReport" variant="secondary" icon="plus" @click="creating = true">New finding</Button>
      <Segmented v-model="state" :options="tabs" class="max-sm:w-full max-sm:[&_[data-part=item]]:flex-1 max-sm:[&_[data-part=item]]:justify-center" />
    </header>

    <div v-if="ticks && items.length" class="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2">
      <Checkbox v-model="allChecked" aria-label="Select all" />
      <template v-if="checked.length">
        <span class="text-sm font-medium text-ink">{{ checked.length }} selected</span>
        <Button size="sm" variant="primary" icon="check" :disabled="busy" @click="askAccept">Accept {{ checked.length }}…</Button>
        <Button size="sm" variant="secondary" icon="circle-slash" :disabled="busy" @click="askDismiss">Dismiss {{ checked.length }}</Button>
        <Button size="sm" variant="ghost" @click="checked = []">Clear</Button>
      </template>
      <p v-else class="text-sm text-muted">{{ data.counts.waiting > items.length ? `Showing the newest ${items.length} of ${data.counts.waiting}` : plural(items.length, "report") }}</p>
    </div>

    <div v-if="items.length" class="flex min-h-0 flex-1">
      <ul class="sk-scroll w-full shrink-0 overflow-y-auto border-line lg:w-[23.75rem] lg:border-r xl:w-[26.25rem]" role="listbox" :aria-label="name" :aria-busy="pending">
        <li
          v-for="i in items"
          :key="i.id"
          :data-report="i.id"
          role="option"
          :aria-selected="i.id === current"
          class="relative flex cursor-pointer gap-3 border-b border-line px-4 py-3 hover:bg-hover aria-selected:bg-active"
          @click="select(i.id)"
        >
          <span v-if="i.id === current" class="absolute inset-y-0 left-0 hidden w-0.5 bg-accent lg:block" aria-hidden="true" />
          <div v-if="ticks" class="pt-0.5" @click.stop>
            <Checkbox :model-value="checked.includes(i.id)" :aria-label="`Select ${i.title}`" @update:model-value="(v: boolean) => toggle(i.id, v)" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="line-clamp-2 text-sm leading-snug text-ink [overflow-wrap:anywhere]">{{ i.title }}</p>
            <p class="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <SeverityBadge :severity="i.severity" variant="dot" />
              <span v-if="i.reporter && sorts" class="inline-flex min-w-0 items-center gap-1"><Icon :name="REPORTER_ICONS[i.source]" :size="12" class="shrink-0" /><span class="truncate">{{ i.reporter.name }}</span></span>
              <span v-if="i.changedAt && i.state === 'waiting'" class="inline-flex items-center gap-1"><Icon name="pencil-line" :size="12" />{{ $t("findings.changes.changed") }}</span>
              <RefTag v-if="i.finding" :value="i.finding.ref" muted />
              <span v-else-if="i.system" class="font-mono text-[0.6875rem] text-ink-2">{{ i.system.key }}</span>
              <span v-if="i.evidenceCount" class="inline-flex items-center gap-1" :title="plural(i.evidenceCount, 'piece of evidence', 'pieces of evidence')"><Icon name="paperclip" :size="12" />{{ i.evidenceCount }}</span>
              <time class="ml-auto shrink-0 tabular-nums text-faint" :datetime="i.decidedAt ?? i.createdAt">{{ timeAgo(i.decidedAt ?? i.createdAt) }}</time>
            </p>
          </div>
        </li>
      </ul>

      <section class="sk-scroll hidden min-w-0 flex-1 overflow-y-auto bg-panel lg:block" aria-label="Selected report">
        <InboxPreview v-if="detail" :detail="detail" :busy="busy" :ticked="!!checked.length" keys @accept="askAccept" @dismiss="askDismiss" @restore="restore" @changes="changesOpen = true" />
        <div v-else-if="loadingDetail" class="grid h-40 place-items-center"><Spinner /></div>
        <p class="flex items-center gap-3 px-7 pb-6 text-xs text-faint">
          <span class="inline-flex items-center gap-1"><Kbd shortcut="J" /><Kbd shortcut="K" /> move</span>
          <span v-if="ticks" class="inline-flex items-center gap-1"><Kbd shortcut="X" /> select</span>
        </p>
      </section>
    </div>
    <EmptyState v-else-if="!pending" icon="inbox" :title="EMPTY.title" :description="EMPTY.description" class="flex-1">
      <Button v-if="data.canReport && state === 'waiting'" variant="secondary" icon="plus" @click="creating = true">New finding</Button>
    </EmptyState>

    <Sheet v-model:open="mobilePreview" side="bottom" title="Report">
      <div class="sk-scroll max-h-[75vh] overflow-y-auto">
        <InboxPreview v-if="detail" :detail="detail" :busy="busy" @accept="askAccept" @dismiss="askDismiss" @restore="restore" @changes="changesOpen = true" />
      </div>
    </Sheet>

    <InboxAcceptDialog v-model:open="accepting" :items="acceptItems" :guess="guess" @accepted="reload" @changed="changed" />
    <Sheet v-if="detail?.original" v-model:open="changesOpen" :title="$t('findings.changes.title')" width-class="w-[min(96vw,720px)]">
      <div class="px-5 py-4"><FindingCompare :before="detail.original" :now="detail" /></div>
    </Sheet>
    <FindingNewDialog v-model:open="creating" @reported="reported" />

    <Dialog
      v-model:open="dismissing"
      size="sm"
      :title="withdraws ? 'Withdraw this report' : dismissItems.length > 1 ? `Dismiss ${dismissItems.length} reports` : 'Dismiss this report'"
      :description="withdraws ? 'It is removed from the inbox. You can move it back later.' : 'It is kept under Dismissed. If an agent or plugin reports it again, it won\'t come back to the inbox.'"
    >
      <TextArea v-model="reason" :label="withdraws ? 'Reason (optional)' : 'Reason (optional, visible to the reporter)'" :placeholder="withdraws ? 'e.g. It was my own test server.' : 'e.g. That server was taken down last week.'" :rows="3" autofocus @keydown.meta.enter="dismiss" @keydown.ctrl.enter="dismiss" />
      <p v-if="error" class="mt-3 text-sm text-danger" role="alert">{{ error }}</p>
      <template #footer>
        <Button variant="ghost" @click="dismissing = false">Cancel</Button>
        <Button variant="primary" :loading="busy" @click="dismiss">{{ withdraws ? "Withdraw" : "Dismiss" }}</Button>
      </template>
    </Dialog>
  </div>
</template>
