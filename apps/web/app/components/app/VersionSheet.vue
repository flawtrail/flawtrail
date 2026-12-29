<script setup lang="ts">
import { Button, Segmented, Sheet, Spinner } from "@flawtrail/ui";

// The earlier versions of a finding, or of a section of the report: compare one with how it
// is now, and put it back if needed. What is compared, and how, is in the slot.

const props = defineProps<{
  /** Where its versions are: /api/findings/… or /api/sections/… */
  of: string;
  /** The version to open with. Otherwise it is the newest one. */
  since?: number | null;
  /** When there are none, why. */
  none: string;
}>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ restored: [] }>();
defineSlots<{ default(p: { before: Record<string, unknown>; all: boolean }): unknown; actions(): unknown }>();

type Kind = "first" | "before" | "agent" | "auto" | "manual" | "review" | "release" | "restore";
interface Row {
  number: number;
  kind: Kind;
  date: string;
  author: string;
  via: string;
}

const rows = ref<Row[]>([]);
const canRestore = ref(false);
const loading = ref(false);
const selected = ref<number | null>(null);
const snapshot = ref<Record<string, unknown> | null>(null);
const loadingSnap = ref(false);
const mode = ref<"changes" | "all">("changes");
const restoring = ref(false);

async function load() {
  loading.value = true;
  try {
    const r = await api<{ items: Row[]; canRestore: boolean }>(`${props.of}/versions`);
    rows.value = r.items;
    canRestore.value = r.canRestore;
    const start = r.items.find((v) => v.number === props.since) ?? (selected.value == null ? r.items[0] : undefined);
    if (start) void pick(start.number);
  } finally {
    loading.value = false;
  }
}
watch(open, (o) => o && void load(), { immediate: true });
watch(
  () => props.of,
  () => {
    selected.value = null;
    snapshot.value = null;
  },
);

async function pick(n: number) {
  selected.value = n;
  loadingSnap.value = true;
  try {
    const r = await api<{ snapshot: Record<string, unknown> }>(`${props.of}/versions/${n}`);
    if (selected.value === n) snapshot.value = r.snapshot;
  } finally {
    loadingSnap.value = false;
  }
}

async function restore() {
  if (selected.value == null) return;
  restoring.value = true;
  try {
    await api(`${props.of}/versions/${selected.value}/restore`, { method: "POST" });
    toast.success($t("app.versions.restored", { number: selected.value }));
    open.value = false;
    emit("restored");
  } finally {
    restoring.value = false;
  }
}

function about(r: Row): string {
  const what = $t(`app.versions.kind.${r.kind}`);
  if (r.via && r.author) return $t("app.versions.byApp", { what, app: r.via, who: r.author });
  const who = r.via || r.author;
  return who ? $t("app.versions.by", { what, who }) : what;
}
</script>

<template>
  <Sheet v-model:open="open" :title="$t('app.versions.title')" width-class="w-[min(96vw,880px)]">
    <div class="flex h-full min-h-0 flex-col sm:flex-row">
      <nav class="sk-scroll max-h-[30vh] shrink-0 overflow-y-auto border-b border-line sm:max-h-none sm:w-60 sm:border-b-0 sm:border-r" :aria-label="$t('app.versions.title')">
        <div v-if="loading" class="grid place-items-center py-10"><Spinner /></div>
        <p v-else-if="!rows.length" class="px-4 py-6 text-sm text-muted">{{ none }}</p>
        <ul v-else class="flex flex-col p-1.5">
          <li v-for="r in rows" :key="r.number">
            <button
              type="button"
              :class="['flex w-full flex-col items-start rounded-md px-2.5 py-2 text-left', selected === r.number ? 'bg-active' : 'hover:bg-hover']"
              :aria-current="selected === r.number || undefined"
              @click="pick(r.number)"
            >
              <span class="flex w-full items-baseline gap-2 text-sm font-medium text-ink">
                {{ $t("app.versions.number", { number: r.number }) }}
                <span class="ml-auto text-xs font-normal text-faint" :title="fullDate(r.date)">{{ timeAgo(r.date) }}</span>
              </span>
              <span class="text-xs text-muted [overflow-wrap:anywhere]">{{ about(r) }}</span>
            </button>
          </li>
        </ul>
      </nav>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div v-if="selected != null" class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5">
          <span class="text-sm text-muted">{{ $t("app.versions.compared", { number: selected }) }}</span>
          <span class="ml-auto flex flex-wrap items-center gap-2">
            <Segmented v-model="mode" size="xs" :aria-label="$t('app.versions.show')" :options="[{ label: $t('app.versions.changes'), value: 'changes' }, { label: $t('app.versions.everything'), value: 'all' }]" />
            <Button v-if="canRestore" size="xs" variant="secondary" icon="history" :loading="restoring" @click="restore">{{ $t("app.versions.restore") }}</Button>
            <slot name="actions" />
          </span>
        </div>
        <div class="sk-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div v-if="loadingSnap" class="grid place-items-center py-16"><Spinner /></div>
          <p v-else-if="!snapshot" class="py-10 text-center text-sm text-muted">{{ $t("app.versions.choose") }}</p>
          <slot v-else :before="snapshot" :all="mode === 'all'" />
        </div>
      </div>
    </div>
  </Sheet>
</template>
