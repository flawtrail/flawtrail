<script setup lang="ts">
import { LOG_TAGS_MAX, LOG_TAG_LENGTH, LOG_TEXT, cleanEntry, secretsIn, timeIn, type LogHolding, type LogTexts } from "@flawtrail/core";
import { Button, DatePicker, ErrorText, Kbd, Notice, Select, TextArea, TextButton, TextField } from "@flawtrail/ui";

// One entry of the activity log, written by hand. Where somebody works from and
// against is the same for hours, so a new entry begins with what the last one had.
const props = defineProps<{ engagementId: string; entry?: LogItem; known: LogKnown; findings: { value: string; label: string }[] }>();
const emit = defineEmits<{ saved: []; close: [] }>();

const zone = myZone();
const last = props.known.last;
const from = (e?: LogItem) => ({
  tool: e?.tool ?? last?.tool ?? "",
  target: e?.target ?? last?.target ?? "",
  source: e?.source ?? last?.source ?? "",
  account: e?.account ?? last?.account ?? "",
  command: e?.command ?? "",
  outcome: e?.outcome ?? "",
  description: e?.description ?? "",
  output: e?.output ?? "",
});
const f = reactive<LogTexts>(from(props.entry));
const tags = ref(props.entry?.tags.join(", ") ?? "");
const findingId = ref(props.entry?.finding?.id ?? "none");

const was = props.entry && { start: wallParts(props.entry.startedAt), end: props.entry.endedAt ? wallParts(props.entry.endedAt) : null };
const day = ref(was?.start.day ?? "");
const start = ref(was?.start.time ?? "");
const end = ref(was?.end?.time ?? "");
/** Only when it isn't the day it began, or the night after. */
const endDay = ref("");
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const usualEnd = computed(() => (day.value && end.value && start.value && end.value < start.value ? nextDay(day.value) : day.value));
if (was?.end && was.end.day !== usualEnd.value) endDay.value = was.end.day;
const now = () => wallParts(new Date().toISOString(), zone);
onMounted(() => {
  if (!props.entry) ({ day: day.value, time: start.value } = now());
});

const more = ref(!!props.entry && !!(props.entry.account || props.entry.description || props.entry.output || props.entry.tags.length || props.entry.finding));

/** The moments, as they were when nobody touched them: an entry can have seconds that the form doesn't show. */
const times = computed(() => {
  const same = (iso: string | null | undefined, d: string, t: string) => (iso && wallParts(iso).day === d && wallParts(iso).time === t ? new Date(iso) : null);
  const startedAt = same(props.entry?.startedAt, day.value, start.value) ?? timeIn(zone, `${day.value}T${start.value}`)?.at ?? null;
  const until = endDay.value || usualEnd.value;
  let endedAt = end.value ? (same(props.entry?.endedAt, until, end.value) ?? timeIn(zone, `${until}T${end.value}`)?.at ?? null) : null;
  // Within the same minute, the seconds of the start count.
  if (startedAt && endedAt && endedAt < startedAt && startedAt.getTime() - endedAt.getTime() < 60_000) endedAt = startedAt;
  return { startedAt, endedAt };
});

const holds = computed(() => secretsIn(f));
const taken = ref<{ before: LogHolding; after: LogHolding; found: string[] } | null>(null);
const takenOut = computed(() => taken.value && (Object.keys(taken.value.after) as (keyof LogHolding)[]).every((k) => f[k] === taken.value!.after[k]));
function takeOut() {
  const { texts, found } = cleanEntry(f);
  taken.value = { before: { command: f.command, description: f.description, output: f.output, account: f.account }, after: texts, found };
  Object.assign(f, texts);
}
function putBack() {
  Object.assign(f, taken.value!.before);
  taken.value = null;
}

const busy = ref(false);
const error = ref("");
const tool = ref<{ focus: () => void } | null>(null);
const command = ref<{ focus: () => void } | null>(null);
async function save() {
  if (busy.value) return;
  const { startedAt, endedAt } = times.value;
  if (!startedAt) return void (error.value = "Choose the day and the time it started. When the clocks are set forward, an hour is missing.");
  if (end.value && !endedAt) return void (error.value = "There is no such time for the end.");
  busy.value = true;
  error.value = "";
  const list = [...new Set(tags.value.split(",").map((t) => t.trim().slice(0, LOG_TAG_LENGTH)).filter(Boolean))].slice(0, LOG_TAGS_MAX);
  const body = { ...f, startedAt: startedAt.toISOString(), endedAt: endedAt?.toISOString() ?? null, tags: list, findingId: findingId.value === "none" ? null : findingId.value };
  try {
    if (props.entry) await api(`/api/log/${props.entry.id}`, { method: "PATCH", body, quiet: true });
    else {
      await api(`/api/engagements/${props.engagementId}/log`, { method: "POST", body, quiet: true });
      Object.assign(f, { command: "", outcome: "", description: "", output: "" });
      [end.value, endDay.value, tags.value, findingId.value, taken.value] = ["", "", "", "none", null];
      ({ day: day.value, time: start.value } = now());
      command.value?.focus();
    }
    emit("saved");
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
defineExpose({ focus: () => tool.value?.focus() });
</script>

<template>
  <form class="flex flex-col gap-3" :aria-label="entry ? 'Change the entry' : 'New entry'" @submit.prevent="save" @keydown.meta.enter.prevent="save" @keydown.ctrl.enter.prevent="save">
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <DatePicker v-model="day" label="Day" class="max-sm:col-span-2" required />
      <TextField v-model="start" label="Started" type="time" required />
      <TextField v-model="end" label="Ended" type="time">
        <template #suffix><TextButton v-if="!end" class="shrink-0 text-xs" @click="end = now().time">Now</TextButton></template>
      </TextField>
      <DatePicker v-if="endDay" v-model="endDay" label="Ended on" :min="day" class="max-sm:col-span-2" />
      <p v-else class="self-end text-xs leading-snug text-muted max-sm:col-span-2 sm:pb-1">
        <template v-if="end && usualEnd !== day">Ended the next day. </template>
        <template v-else-if="!end">No end: it took a moment, or still runs. </template>
        <TextButton v-if="end" class="text-xs" @click="endDay = usualEnd">Another day</TextButton>
      </p>
    </div>
    <div class="grid gap-3 sm:grid-cols-2">
      <TextField ref="tool" v-model="f.tool" label="Tool" :suggestions="known.tools" :maxlength="LOG_TEXT.tool" placeholder="nmap, Burp Repeater, phone call" autocomplete="off" />
      <TextField v-model="f.target" label="Target" :suggestions="known.targets" :maxlength="LOG_TEXT.target" placeholder="Host, address, network or link" autocomplete="off" />
    </div>
    <TextArea ref="command" v-model="f.command" label="Command or request" :rows="1" mono autosize />
    <div class="grid gap-3 sm:grid-cols-2">
      <TextField v-model="f.source" label="From address" :suggestions="known.sources" :maxlength="LOG_TEXT.source" placeholder="As the target sees it" autocomplete="off" />
      <TextField v-model="f.outcome" label="What came of it" :maxlength="LOG_TEXT.outcome" autocomplete="off" />
    </div>
    <template v-if="more">
      <div class="grid gap-3 sm:grid-cols-2">
        <TextField v-model="f.account" label="Account used" :suggestions="known.accounts" :maxlength="LOG_TEXT.account" placeholder="Its name, not its password" autocomplete="off" />
        <TextField v-model="tags" label="Tags" placeholder="recon, web" autocomplete="off" />
      </div>
      <TextArea v-model="f.description" label="What it was for" :rows="1" autosize />
      <TextArea v-model="f.output" label="Output" :rows="2" mono autosize placeholder="The lines that matter" />
      <Select v-model="findingId" label="Finding" :options="findings" />
    </template>

    <Notice v-if="holds.length">
      This looks like it holds {{ inWords(holds) }}. Everybody on the team can read the log, and it goes into backups.
      <TextButton class="ml-1" @click="takeOut">Take that out</TextButton>
    </Notice>
    <p v-else-if="takenOut" role="status" class="text-sm text-muted">Took out {{ inWords(taken!.found) }}. <TextButton @click="putBack">Put back</TextButton></p>
    <ErrorText v-if="error">{{ error }}</ErrorText>

    <div class="flex flex-wrap items-center gap-2">
      <TextButton v-if="!more" @click="more = true">Account, tags, output and finding</TextButton>
      <span class="ml-auto hidden items-center gap-1 text-xs text-faint sm:inline-flex"><Kbd shortcut="Mod+Enter" /> to {{ entry ? "save" : "add" }}</span>
      <Button size="sm" variant="ghost" class="max-sm:ml-auto" @click="emit('close')">{{ entry ? "Cancel" : "Close" }}</Button>
      <Button type="submit" size="sm" variant="primary" :loading="busy">{{ entry ? "Save" : "Add entry" }}</Button>
    </div>
  </form>
</template>
