<script setup lang="ts">
import { LOG_FILE_CHARS, LOG_FILE_MAX, isZone, readLogFile } from "@flawtrail/core";
import { Button, Dialog, ErrorText, Icon, Notice, SuggestField, Switch, TextButton } from "@flawtrail/ui";
import type { InternalApi } from "nitropack/types";

// A log that was kept elsewhere, as CSV. It is read here first, so that people see
// what will come of it before anything is saved. The server reads it again.
const props = defineProps<{ engagementId: string; canWrite: boolean }>();
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ changed: [] }>();

type Earlier = InternalApi["/api/engagements/:id/log/imports"]["get"]["items"][number];
const name = ref("");
const text = ref("");
const zone = ref(myZone());
const clean = ref(false);
const dragging = ref(false);
const busy = ref(false);
const error = ref("");
const earlier = ref<Earlier[]>([]);

const load = async () => void (earlier.value = (await api<{ items: Earlier[] }>(`/api/engagements/${props.engagementId}/log/imports`, { errorTitle: "Couldn't load the earlier imports" }).catch(() => ({ items: [] }))).items);
watch(open, (v) => {
  if (!v) return;
  [name.value, text.value, error.value, clean.value] = ["", "", "", false];
  void load();
});

/** Spreadsheets save in the old Western encoding or UTF-16 too. */
function decode(b: ArrayBuffer): string {
  const [x, y] = new Uint8Array(b, 0, Math.min(2, b.byteLength));
  if (x === 0xff && y === 0xfe) return new TextDecoder("utf-16le").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}
async function choose(f: File | null | undefined) {
  error.value = "";
  if (!f) return;
  if (f.size > LOG_FILE_CHARS) return void (error.value = "The file is larger than 5 MB. Split it into several.");
  name.value = f.name;
  text.value = decode(await f.arrayBuffer());
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  void choose(e.dataTransfer?.files?.[0]);
}

const zones = computed(() => (open.value ? allZones() : []));
const zoneOk = computed(() => isZone(zone.value.trim()));
const file = computed(() => (text.value ? readLogFile(text.value, zoneOk.value ? zone.value.trim() : "UTC", new Date()) : null));
const span = computed(() => {
  const at = file.value?.rows.map((r) => r.startedAt.getTime()) ?? [];
  if (!at.length) return "";
  const [a, b] = [at.reduce((x, y) => Math.min(x, y)), at.reduce((x, y) => Math.max(x, y))].map((t) => formatDate(new Date(t), { day: "numeric", month: "long", year: "numeric" }));
  return a === b ? a! : `${a} to ${b}`;
});

async function send() {
  if (busy.value || !file.value?.rows.length || !zoneOk.value) return;
  busy.value = true;
  error.value = "";
  try {
    const r = await api<{ importId: string; added: number; known: number }>(`/api/engagements/${props.engagementId}/log/imports`, { method: "POST", body: { text: text.value, zone: zone.value.trim(), fileName: name.value, clean: clean.value }, quiet: true });
    toast.success(r.added ? `${plural(r.added, "entry", "entries")} imported` : "All entries in this file were already imported", r.added && r.known ? { description: `${plural(r.known, "row")} were there already.` } : undefined);
    emit("changed");
    open.value = false;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
async function takeBack(i: Earlier) {
  const { removed } = await api<{ removed: number }>(`/api/engagements/${props.engagementId}/log/imports/${i.id}`, { method: "DELETE" });
  toast.success(`${plural(removed, "entry", "entries")} removed`);
  emit("changed");
  await load();
}
</script>

<template>
  <Dialog v-model:open="open" title="Import a log" description="A CSV file from a spreadsheet or another tool. The first row must have the column names, and one column must have the time." size="lg">
    <div class="flex flex-col gap-4">
      <label
        v-if="canWrite"
        class="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors focus-within:outline-2 focus-within:outline-accent"
        :class="dragging ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-hover'"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <Icon :name="name ? 'file-check-2' : 'file-up'" :size="22" :class="name ? 'text-success' : 'text-faint'" />
        <span class="max-w-full truncate text-sm font-medium text-ink">{{ name || "Drop a CSV file here, or choose one" }}</span>
        <span class="text-xs text-muted">{{ name ? "Drop another file to replace it." : `Up to ${LOG_FILE_MAX.toLocaleString("en-GB")} entries.` }}</span>
        <input type="file" class="sr-only" accept=".csv,.tsv,.txt,text/csv" @change="choose(($event.target as HTMLInputElement).files?.[0])" />
      </label>

      <template v-if="file">
        <SuggestField v-model="zone" label="Time zone" :suggestions="zones" help="Used for times in the file that have no time zone." :error="zoneOk ? null : 'Choose a time zone from the list, such as Europe/Oslo.'" />
        <div v-if="file.rows.length" class="text-sm">
          <p class="font-medium text-ink">{{ plural(file.rows.length, "entry", "entries") }}, {{ span }}</p>
          <p class="mt-1 text-ink-2">{{ file.columns.map((c) => (c.field === c.from ? c.field : `${c.field} from “${c.from}”`)).join(", ") }}.</p>
          <p v-if="file.ignored.length" class="mt-1 text-muted">Left out: {{ inWords(file.ignored) }}.</p>
          <p v-if="file.cut" class="mt-1 text-muted">{{ plural(file.cut, "text is", "texts are") }} longer than an entry holds, and cut.</p>
          <p v-if="file.more" class="mt-1 text-muted">The file has too many rows. Import the rest from a separate file.</p>
          <p v-if="zoneOk && zone.trim() !== myZone()" class="mt-1 text-muted">Times below are in your time zone, {{ myZone().replaceAll("_", " ") }}.</p>
          <ol class="mt-3 divide-y divide-line rounded-md border border-line" aria-label="First entries">
            <li v-for="(r, i) in file.rows.slice(0, 3)" :key="i" class="flex flex-wrap gap-x-3 px-3 py-1.5 text-xs text-ink-2 [overflow-wrap:anywhere]">
              <span class="tabular-nums text-muted">{{ fullDate(r.startedAt) }}</span><span v-if="r.who">{{ r.who }}</span><span class="font-medium text-ink">{{ r.tool || r.description || r.command }}</span><span class="font-mono">{{ r.target }}</span>
            </li>
          </ol>
        </div>
        <Notice v-if="file.unsure">Dates such as 04/12/2026 are read as day/month. If the first entries below look wrong, change the dates in the file to the format 2026-12-04.</Notice>
        <Notice v-if="file.problems.length">
          <p class="font-medium text-ink">{{ file.rows.length ? `${plural(file.problems.length, "row")} can't be used` : "Nothing in this file can be used" }}</p>
          <ul class="mt-1 text-xs"><li v-for="p in file.problems.slice(0, 5)" :key="p.row">Row {{ p.row }}: {{ p.why }}</li></ul>
          <p v-if="file.problems.length > 5" class="mt-1 text-xs text-muted">And {{ file.problems.length - 5 }} more.</p>
        </Notice>
        <Notice v-if="file.secrets">
          {{ plural(file.secrets, "row looks", "rows look") }} like {{ file.secrets === 1 ? "it holds" : "they hold" }} a password or a token. Everyone on the security team can read the log.
          <Switch v-model="clean" class="mt-2" label="Remove what looks like passwords and tokens" />
        </Notice>
      </template>
      <ErrorText v-if="error">{{ error }}</ErrorText>

      <section v-if="earlier.length" aria-label="Earlier imports">
        <h3 class="mb-1 text-sm font-medium text-ink">Earlier imports</h3>
        <ul class="divide-y divide-line text-sm">
          <li v-for="i in earlier" :key="i.id" class="flex items-center gap-3 py-2">
            <span class="min-w-0 flex-1 text-ink-2">{{ plural(i.entries, "entry", "entries") }}<template v-if="i.by"> by {{ i.by }}</template>, {{ timeAgo(i.at) }}</span>
            <TextButton v-if="i.canRemove" @click="takeBack(i)">Undo import</TextButton>
          </li>
        </ul>
      </section>
    </div>
    <template v-if="canWrite" #footer>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button variant="primary" icon="file-input" :loading="busy" :disabled="!file?.rows.length || !zoneOk" @click="send">{{ file?.rows.length ? `Import ${plural(file.rows.length, "entry", "entries")}` : "Import" }}</Button>
    </template>
  </Dialog>
</template>
