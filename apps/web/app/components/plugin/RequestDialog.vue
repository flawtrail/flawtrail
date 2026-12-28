<script setup lang="ts">
import { Button, Dialog, ErrorText, Icon, LoadingText, Notice, TextArea, toast } from "@flawtrail/ui";
import type { Value } from "./RequestFields.vue";

// Read all of what a plugin will send or do, change it, and say yes. For what
// an agent asked for, and for what people start themselves. One for the whole
// app, in the layout; readFirst() opens it.

const shown = ref<ToRead | null>(null);
const values = ref<Record<string, Value>>({});
const error = ref("");
const wrong = ref<{ field: string; message: string } | null>(null);
const busy = ref<"" | "yes" | "no">("");
/** What can't be sent by a program is copied, and their page is opened. Then only the person knows whether it is done. */
const opened = ref(false);
const refusing = ref(false);
/** Somebody else decided, or the agent took it back, while this was open. */
const over = ref(false);
const note = ref("");
const { load: loadWaiting } = useWaiting();
const { load: loadCounts } = usePluginCounts();

const open = computed({ get: () => !!reading.value, set: (v) => !v && (over.value ? decided() : close(false)) });
function close(decided: boolean) {
  const r = reading.value;
  reading.value = null;
  r?.done(decided);
}
const path = computed(() => {
  const w = reading.value?.what;
  return !w ? "" : "request" in w ? `/api/requests/${encodeURIComponent(w.request)}` : `/api/plugins/${encodeURIComponent(w.plugin)}/tools/${encodeURIComponent(w.tool)}`;
});

function failed(e: unknown) {
  error.value = errorMessage(e);
  over.value = !!(e as { data?: { data?: { over?: boolean } } }).data?.data?.over;
}

/** In a long window the reason can be further down than anybody sees. */
watch([error, wrong], () => document.querySelector('[role="dialog"] :is([role="alert"], .sk-error)')?.scrollIntoView({ block: "center" }), { flush: "post" });

async function look() {
  shown.value = null;
  error.value = note.value = "";
  wrong.value = null;
  opened.value = refusing.value = over.value = false;
  const r = reading.value;
  if (!r) return;
  try {
    const got = "request" in r.what ? await $fetch<ToRead>(path.value) : await $fetch<ToRead>(`${path.value}/review`, { method: "POST", body: { input: r.what.input } });
    if (reading.value !== r) return;
    shown.value = got;
    values.value = Object.fromEntries(got.fields.map((f) => [f.key, f.value ?? null]));
  } catch (e) {
    if (reading.value === r) failed(e);
  }
}
watch(reading, look);

const byHand = computed(() => shown.value?.review?.byHand);
const yes = computed(() => (byHand.value ? shown.value!.tool.button || "Copy and open their page" : shown.value?.tool.button || "Approve"));
/** The ids of files that are shown themselves. */
const isFiles = ({ value }: ToRead["fields"][number]) => Array.isArray(value) && value.length > 0 && value.every((id) => shown.value!.files.some((f) => f.id === id));
/** For a form somebody fills in on another page, what is empty is nothing to copy. */
const fields = computed(() => (shown.value?.fields ?? []).filter((f) => !isFiles(f) && (!byHand.value || !f.optional || (f.value !== null && f.value !== ""))));
const about = computed(() => {
  const s = shown.value;
  if (!s) return null;
  return s.finding ? { to: `/findings/${s.finding.id}`, text: s.finding.title } : s.engagement ? { to: `/engagements/${s.engagement.id}`, text: `${s.engagement.code}, ${s.engagement.title}` } : null;
});

/** In the click itself: browsers only then let a page be copied from and another be opened. */
function copyAndOpen() {
  const { copy, open: href } = byHand.value!;
  void copyText(String(values.value[copy] ?? ""), "Copied. Paste it on their page.");
  openPluginLink(href);
  opened.value = true;
}

async function send() {
  const s = shown.value!;
  busy.value = "yes";
  error.value = "";
  wrong.value = null;
  try {
    const { what } = reading.value!;
    // What it is about came along with what was filled in, and isn't one of the fields.
    const input = { ...("input" in what && what.input), ...Object.fromEntries(s.fields.map((f) => [f.key, values.value[f.key] ?? null])) };
    const r = await $fetch<{ message: string; href: string }>(s.id ? `${path.value}/approve` : path.value, { method: "POST", body: s.id ? { version: s.version, input } : { input } });
    toast.success(r.message || "Done", { description: s.plugin.name, action: r.href ? { label: "Open", onClick: () => openPluginLink(r.href) } : undefined });
    decided();
  } catch (e) {
    const field = (e as { data?: { data?: { field?: string } } }).data?.data?.field;
    // One that isn't shown can't say it itself.
    if (field && fields.value.some((f) => f.key === field)) wrong.value = { field, message: errorMessage(e) };
    else failed(e);
    opened.value = false;
  } finally {
    busy.value = "";
  }
}
async function refuse() {
  busy.value = "no";
  error.value = "";
  try {
    await $fetch(`${path.value}/refuse`, { method: "POST", body: { note: note.value } });
    toast.success("Request declined", { description: `${shown.value!.askedBy!.name} can see your reason.` });
    decided();
  } catch (e) {
    failed(e);
  } finally {
    busy.value = "";
  }
}
function decided() {
  close(true);
  void loadWaiting();
  void loadCounts();
}
</script>

<template>
  <Dialog v-model:open="open" size="lg" :title="shown?.tool.title ?? 'Review request'">
    <LoadingText v-if="!shown && !error" class="py-6">Loading…</LoadingText>
    <div v-if="shown" class="flex flex-col gap-4">
      <div class="flex items-start gap-3">
        <PluginIcon :plugin="shown.plugin" :size="36" />
        <div class="min-w-0 text-sm">
          <p v-if="about" class="font-medium text-ink [overflow-wrap:anywhere]"><NuxtLink :to="about.to" class="hover:underline" @click="close(false)">{{ about.text }}</NuxtLink></p>
          <p :class="['[overflow-wrap:anywhere]', shown.plugin.repository ? 'text-danger' : 'text-muted']"><template v-if="shown.askedBy">Requested by {{ shown.askedBy.name }}, {{ timeAgo(shown.askedBy.at) }}. Uses</template><template v-else>Uses</template> {{ pluginOrigin(shown.plugin) }}.</p>
        </div>
      </div>
      <Notice v-if="shown.blocked" tone="warning">This can't be approved right now. {{ shown.blocked }}</Notice>
      <Notice v-if="shown.problem" tone="danger">Last attempt failed: {{ shown.problem }}</Notice>
      <p v-for="(n, i) in shown.review?.notes ?? []" :key="i" :class="['flex gap-2 rounded-md px-3 py-2 text-sm', { neutral: 'bg-sunken text-ink-2', info: 'bg-info-soft text-info', success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', danger: 'bg-danger-soft text-danger' }[n.tone]]">
        <Icon :name="n.tone === 'success' ? 'circle-check' : n.tone === 'warning' ? 'triangle-alert' : n.tone === 'danger' ? 'circle-alert' : 'info'" :size="15" class="mt-0.5 shrink-0" />{{ n.text }}
      </p>
      <RequestFields v-model="values" :fields="fields" :wrong="wrong" :disabled="!!busy || refusing || over || !!shown.blocked" />
      <RequestFiles v-if="shown.files.length" :files="shown.files" />
      <TextArea v-if="refusing && !over" v-model="note" :label="`Reason (visible to ${shown.askedBy?.name})`" :rows="2" autofocus />
    </div>
    <ErrorText v-if="error" class="mt-3">{{ error }}</ErrorText>
    <template #footer>
      <Button v-if="over" variant="secondary" @click="open = false">Close</Button>
      <template v-else-if="refusing">
        <Button variant="ghost" :disabled="!!busy" @click="refusing = false">Back</Button>
        <Button variant="danger" :loading="busy === 'no'" @click="refuse">Decline</Button>
      </template>
      <template v-else-if="opened">
        <p class="mr-auto text-sm text-ink-2">Have you submitted it there?</p>
        <Button variant="ghost" :disabled="!!busy" @click="opened = false">Not yet</Button>
        <Button variant="primary" :loading="busy === 'yes'" @click="send">Yes, submitted</Button>
      </template>
      <template v-else>
        <Button v-if="shown?.id" variant="ghost" class="mr-auto text-danger" :disabled="!!busy" @click="refusing = true">Decline</Button>
        <Button variant="ghost" @click="open = false">{{ shown ? "Cancel" : "Close" }}</Button>
        <Button v-if="shown ? shown.blocked : error" variant="secondary" @click="look">Check again</Button>
        <Button v-else-if="shown" variant="primary" :icon="byHand ? 'copy' : undefined" :loading="busy === 'yes'" @click="byHand ? copyAndOpen() : send()">{{ yes }}</Button>
      </template>
    </template>
  </Dialog>
</template>
