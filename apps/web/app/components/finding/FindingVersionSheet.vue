<script setup lang="ts">
import { NARRATIVE_FIELDS, diffDocuments, diffStats, diffWords, type DocNode } from "@flawtrail/core";
import { Button, Icon, Segmented, Sheet, Spinner } from "@flawtrail/ui";
import type { FindingDetail } from "~/utils/finding-types";

// Earlier versions of a finding: saved every hour of editing, at QA
// approval, at release and before a restore. Compare one with the finding
// as it is now, and put it back if needed.

const props = defineProps<{ finding: FindingDetail }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ restored: [] }>();

interface Row {
  number: number;
  kind: string;
  date: string;
  author: string;
}
const KIND: Record<string, string> = { auto: "Saved while editing", manual: "Saved before a restore", review: "Approved in QA", release: "Released to the owner", restore: "Restored" };

const rows = ref<Row[]>([]);
const canRestore = ref(false);
const loading = ref(false);
const selected = ref<number | null>(null);
const snapshot = ref<Record<string, unknown> | null>(null);
const loadingSnap = ref(false);
const mode = ref<"changes" | "all">("changes");
const restoring = ref(false);

watch(open, async (o) => {
  if (!o) return;
  loading.value = true;
  try {
    const r = await api<{ items: Row[]; canRestore: boolean }>(`/api/findings/${props.finding.id}/versions`);
    rows.value = r.items;
    canRestore.value = r.canRestore;
    if (r.items[0] && selected.value == null) void pick(r.items[0].number);
  } finally {
    loading.value = false;
  }
});
watch(
  () => props.finding.id,
  () => {
    selected.value = null;
    snapshot.value = null;
  },
);

async function pick(n: number) {
  selected.value = n;
  loadingSnap.value = true;
  try {
    const r = await api<{ snapshot: Record<string, unknown> }>(`/api/findings/${props.finding.id}/versions/${n}`);
    snapshot.value = r.snapshot;
  } finally {
    loadingSnap.value = false;
  }
}

const meta = computed(() => {
  const s = snapshot.value;
  if (!s) return [];
  const f = props.finding;
  const out: { label: string; before: string; after: string }[] = [];
  const add = (label: string, before: unknown, after: unknown) => {
    const b = Array.isArray(before) ? before.join(", ") : String(before ?? "");
    const a = Array.isArray(after) ? after.join(", ") : String(after ?? "");
    if (b !== a) out.push({ label, before: b, after: a });
  };
  add("Title", s.title, f.title);
  add("Severity", sevLabel(String(s.severity ?? "")), sevLabel(f.severity));
  add("CVSS", s.cvssVector, f.cvss?.vector ?? "");
  add("CWE", s.cwe ? `CWE-${s.cwe}` : "", f.cwe ? `CWE-${f.cwe}` : "");
  add("OWASP", s.owasp, f.owasp);
  add("Affected", s.affected, f.affected);
  add("References", s.references, f.references);
  return out;
});
const fields = computed(() => {
  const s = snapshot.value;
  if (!s) return [];
  return NARRATIVE_FIELDS.map((nf) => {
    const rows = diffDocuments((s[nf.key] as DocNode | null) ?? null, (props.finding[nf.key] as DocNode | null) ?? null);
    const stats = diffStats(rows);
    return { key: nf.key, label: nf.label, rows, changed: stats.added + stats.removed + stats.changed > 0 };
  });
});
const unchanged = computed(() => !meta.value.length && !fields.value.some((f) => f.changed));

async function restore() {
  if (selected.value == null) return;
  restoring.value = true;
  try {
    await api(`/api/findings/${props.finding.id}/versions/${selected.value}/restore`, { method: "POST" });
    toast.success(`Version ${selected.value} restored. The previous text is saved as a version.`);
    open.value = false;
    emit("restored");
  } finally {
    restoring.value = false;
  }
}
</script>

<template>
  <Sheet v-model:open="open" title="Version history" width-class="w-[min(96vw,880px)]">
    <div class="flex h-full min-h-0 flex-col sm:flex-row">
      <nav class="sk-scroll shrink-0 overflow-y-auto border-b border-line sm:w-60 sm:border-b-0 sm:border-r" aria-label="Versions">
        <div v-if="loading" class="grid place-items-center py-10"><Spinner /></div>
        <p v-else-if="!rows.length" class="px-4 py-6 text-sm text-muted">No versions yet. One is saved after each hour of editing, at QA approval and at release.</p>
        <ul v-else class="flex flex-col p-1.5">
          <li v-for="r in rows" :key="r.number">
            <button
              type="button"
              :class="['flex w-full flex-col items-start rounded-md px-2.5 py-2 text-left', selected === r.number ? 'bg-active' : 'hover:bg-hover']"
              :aria-current="selected === r.number || undefined"
              @click="pick(r.number)"
            >
              <span class="flex w-full items-baseline gap-2 text-sm font-medium text-ink">
                Version {{ r.number }}
                <span class="ml-auto text-xs font-normal text-faint" :title="fullDate(r.date)">{{ timeAgo(r.date) }}</span>
              </span>
              <span class="text-xs text-muted">{{ KIND[r.kind] ?? r.kind }}<template v-if="r.author"> by {{ r.author }}</template></span>
            </button>
          </li>
        </ul>
      </nav>

      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div v-if="selected != null" class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5">
          <span class="text-sm text-muted">Version {{ selected }} compared with the current text</span>
          <Segmented v-model="mode" size="xs" class="ml-auto" :options="[{ label: 'Changes', value: 'changes' }, { label: 'Full text', value: 'all' }]" />
          <Button v-if="canRestore" size="xs" variant="secondary" icon="history" :loading="restoring" @click="restore">Restore this version</Button>
        </div>
        <div class="sk-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div v-if="loadingSnap" class="grid place-items-center py-16"><Spinner /></div>
          <p v-else-if="!snapshot" class="py-10 text-center text-sm text-muted">Choose a version to compare.</p>
          <p v-else-if="unchanged" class="flex items-center justify-center gap-2 py-10 text-sm text-muted"><Icon name="check" :size="15" />No differences. This version matches the finding.</p>
          <div v-else class="flex flex-col gap-6">
            <section v-if="meta.length" class="flex flex-col gap-1.5">
              <h3 class="text-xs font-medium text-muted">Details</h3>
              <div v-for="m in meta" :key="m.label" class="grid grid-cols-[96px_1fr] gap-3 text-sm">
                <span class="text-muted">{{ m.label }}</span>
                <span class="min-w-0 break-words">
                  <span v-for="(p, i) in diffWords(m.before, m.after)" :key="i" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : 'text-ink-2'">{{ p.value }}</span>
                </span>
              </div>
            </section>
            <section v-for="fd in fields.filter((x) => mode === 'all' || x.changed)" :key="fd.key" class="flex flex-col gap-1.5">
              <h3 class="text-xs font-medium text-muted">{{ fd.label }}<span v-if="!fd.changed" class="text-faint"> (unchanged)</span></h3>
              <div class="flex flex-col gap-1 pl-3.5 text-sm leading-relaxed">
                <template v-for="(r, i) in fd.rows" :key="i">
                  <div v-if="r.kind === 'same'" v-show="mode === 'all'" class="text-muted">{{ r.block.text }}</div>
                  <div v-else-if="r.kind === 'added'" class="sk-cmp-add">{{ r.block.text || "(empty)" }}</div>
                  <div v-else-if="r.kind === 'removed'" class="sk-cmp-del">{{ r.block.text || "(empty)" }}</div>
                  <div v-else class="sk-cmp-chg">
                    <span v-for="(p, j) in r.parts" :key="j" :class="p.added ? 'sk-diff-add' : p.removed ? 'sk-diff-del' : ''">{{ p.value }}</span>
                  </div>
                </template>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </Sheet>
</template>
