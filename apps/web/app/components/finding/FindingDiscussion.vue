<script setup lang="ts">
import { NARRATIVE_FIELDS } from "@flawtrail/core";
import { Button, Icon, Menu, Segmented, TextArea, TextButton, Tooltip, type MenuEntry } from "@flawtrail/ui";
import type { FindingThread, ThreadComment, ThreadDraft } from "~/utils/finding-types";

// Talking about a finding. Internal threads stay with the testing team;
// shared threads (only once the finding is released) are where testers and
// system owners talk. Owners only ever see shared threads.

const props = defineProps<{
  findingId: string;
  threads: FindingThread[];
  /** The reader is on the testing team (sees and writes internal threads). */
  canSeeInternal: boolean;
  canComment: boolean;
  released: boolean;
  /** Owner view: every thread is shared, so don't label them. */
  ownerView?: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();

const fieldLabel = (k: string) => NARRATIVE_FIELDS.find((f) => f.key === k)?.label ?? "";
const showResolved = ref(false);
const open = computed(() => props.threads.filter((t) => !t.resolved));
const resolved = computed(() => props.threads.filter((t) => t.resolved));
const shown = computed(() => (showResolved.value ? props.threads : open.value));

// ── New thread ──────────────────────────────────────────────────────
const draft = ref<ThreadDraft>({ field: "", quote: "" });
const body = ref("");
const visibility = ref<"internal" | "shared">(props.canSeeInternal ? "internal" : "shared");
const sending = ref(false);
const composer = ref<{ focus: () => void } | null>(null);
const root = ref<HTMLElement | null>(null);

function start(d: ThreadDraft) {
  draft.value = d;
  void nextTick(() => {
    root.value?.scrollIntoView({ behavior: "smooth", block: "end" });
    composer.value?.focus();
  });
}
async function send() {
  if (!body.value.trim() || sending.value) return;
  sending.value = true;
  try {
    await api(`/api/findings/${props.findingId}/threads`, { method: "POST", body: { body: body.value.trim(), visibility: props.canSeeInternal ? visibility.value : "shared", field: draft.value.field, quote: draft.value.quote } });
    body.value = "";
    draft.value = { field: "", quote: "" };
    emit("changed");
  } finally {
    sending.value = false;
  }
}

// ── Replies and moderation ──────────────────────────────────────────
const replying = ref<string | null>(null);
const reply = ref("");
const editing = ref<string | null>(null);
const editBody = ref("");

async function sendReply(t: FindingThread) {
  if (!reply.value.trim()) return;
  await api(`/api/threads/${t.id}/comments`, { method: "POST", body: { body: reply.value.trim() } });
  reply.value = "";
  replying.value = null;
  emit("changed");
}
async function setResolved(t: FindingThread, value: boolean) {
  await api(`/api/threads/${t.id}`, { method: "PATCH", body: { resolved: value } });
  emit("changed");
}
async function deleteThread(t: FindingThread) {
  await api(`/api/threads/${t.id}`, { method: "DELETE" });
  toast.success("Thread deleted.");
  emit("changed");
}
function startEdit(c: ThreadComment) {
  editing.value = c.id;
  editBody.value = c.body;
}
async function saveEdit(c: ThreadComment) {
  if (!editBody.value.trim()) return;
  await api(`/api/comments/${c.id}`, { method: "PATCH", body: { body: editBody.value.trim() } });
  editing.value = null;
  emit("changed");
}
async function deleteComment(c: ThreadComment) {
  await api(`/api/comments/${c.id}`, { method: "DELETE" });
  emit("changed");
}
function commentMenu(c: ThreadComment): MenuEntry[] {
  return [
    { label: "Edit", icon: "pencil-line", onSelect: () => startEdit(c) },
    { label: "Delete comment", icon: "trash-2", danger: true, onSelect: () => void deleteComment(c) },
  ];
}
const { user } = useMe();
const canDeleteThread = (t: FindingThread) => t.createdBy.id === user.value?.id;

defineExpose({ start });
</script>

<template>
  <div ref="root" class="flex flex-col gap-4">
    <p v-if="!threads.length && !canComment" class="text-sm text-faint">No discussion yet.</p>

    <article v-for="t in shown" :key="t.id" :class="['flex flex-col gap-3', t.resolved && 'opacity-70']">
      <header v-if="!ownerView || t.field || t.resolved" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <template v-if="!ownerView">
          <span v-if="t.visibility === 'shared'" class="inline-flex items-center gap-1 font-medium text-accent"><Icon name="users" :size="12" />Shared with system owners</span>
          <span v-else class="inline-flex items-center gap-1 text-muted"><Icon name="lock" :size="12" />Internal</span>
        </template>
        <span v-if="t.field" class="text-muted">on {{ fieldLabel(t.field).toLowerCase() }}</span>
        <span v-if="t.resolved" class="inline-flex items-center gap-1 text-success"><Icon name="circle-check" :size="12" />Resolved</span>
        <span class="flex-1" />
        <Tooltip v-if="canComment" :content="t.resolved ? 'Reopen the thread' : 'Resolve the thread'">
          <Button variant="ghost" size="xs" square :icon="t.resolved ? 'rotate-ccw' : 'check'" :aria-label="t.resolved ? 'Reopen thread' : 'Resolve thread'" @click="setResolved(t, !t.resolved)" />
        </Tooltip>
        <Menu v-if="canDeleteThread(t)" :items="[{ label: 'Delete thread', icon: 'trash-2', danger: true, onSelect: () => void deleteThread(t) }]" placement="bottom-end">
          <Button variant="ghost" size="xs" square icon="ellipsis" aria-label="Thread actions" />
        </Menu>
      </header>
      <blockquote v-if="t.quote" class="border-l-2 border-line-strong pl-3 text-sm italic text-muted">{{ t.quote }}</blockquote>

      <div v-for="c in t.comments" :key="c.id" class="group/c flex gap-2.5">
        <PersonAvatar :person="c.author" :size="22" class="mt-0.5" />
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-2">
            <template v-if="c.from">
              <span class="min-w-0 text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ c.from }}</span>
              <PersonCard :person="c.author" class="shrink-0 text-xs text-muted hover:underline">through {{ c.author.name }}</PersonCard>
            </template>
            <PersonCard v-else :person="c.author" class="text-sm font-medium text-ink hover:underline">{{ c.author.name }}</PersonCard>
            <time class="text-xs text-faint" :datetime="c.createdAt" :title="fullDate(c.createdAt)">{{ timeAgo(c.createdAt) }}</time>
            <span v-if="c.editedAt" class="text-xs text-faint" :title="`Edited ${fullDate(c.editedAt)}`">edited</span>
            <span class="flex-1" />
            <Menu v-if="c.mine" :items="commentMenu(c)" placement="bottom-end">
              <Button variant="ghost" size="xs" square icon="ellipsis" class="opacity-0 pointer-coarse:size-9 pointer-coarse:opacity-100 group-hover/c:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label="Comment actions" />
            </Menu>
          </div>
          <form v-if="editing === c.id" class="mt-1 flex flex-col gap-2" @submit.prevent="saveEdit(c)">
            <TextArea v-model="editBody" :rows="2" autosize autofocus @keydown.meta.enter.prevent="saveEdit(c)" @keydown.ctrl.enter.prevent="saveEdit(c)" @keydown.esc.stop="editing = null" />
            <div class="flex gap-2">
              <Button size="xs" variant="primary" type="submit">Save</Button>
              <Button size="xs" variant="ghost" @click="editing = null">Cancel</Button>
            </div>
          </form>
          <p v-else class="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-2">{{ c.body }}</p>
        </div>
      </div>

      <div v-if="canComment" class="pl-[32px]">
        <form v-if="replying === t.id" class="flex flex-col gap-2" @submit.prevent="sendReply(t)">
          <TextArea v-model="reply" :rows="2" autosize autofocus placeholder="Reply" @keydown.meta.enter.prevent="sendReply(t)" @keydown.ctrl.enter.prevent="sendReply(t)" @keydown.esc.stop="replying = null" />
          <div class="flex flex-wrap items-center gap-2">
            <Button size="xs" variant="primary" type="submit" :disabled="!reply.trim()" shortcut="Mod+Enter">Reply</Button>
            <Button size="xs" variant="ghost" @click="replying = null">Cancel</Button>
            <span v-if="t.outside" class="text-xs text-muted">Only seen here, not where this came from.</span>
          </div>
        </form>
        <TextButton v-else @click="(replying = t.id), (reply = '')">Reply</TextButton>
      </div>
      <div class="border-b border-line" />
    </article>

    <TextButton v-if="resolved.length" class="self-start" @click="showResolved = !showResolved">
      {{ showResolved ? "Hide resolved threads" : `Show ${plural(resolved.length, "resolved thread")}` }}
    </TextButton>

    <form v-if="canComment" class="flex flex-col gap-2" @submit.prevent="send">
      <div v-if="draft.quote || draft.field" class="flex items-start gap-2 rounded-md bg-sunken px-2.5 py-1.5 text-xs text-muted">
        <Icon name="quote" :size="13" class="mt-0.5 shrink-0" />
        <span class="min-w-0 flex-1">
          <span v-if="draft.field">On {{ fieldLabel(draft.field).toLowerCase() }}<template v-if="draft.quote">: </template></span>
          <span v-if="draft.quote" class="italic">“{{ draft.quote.length > 160 ? `${draft.quote.slice(0, 160)}…` : draft.quote }}”</span>
        </span>
        <button type="button" class="grid size-4 place-items-center rounded hover:bg-hover hover:text-ink" aria-label="Don't quote" @click="draft = { field: '', quote: '' }"><Icon name="x" :size="12" /></button>
      </div>
      <TextArea
        ref="composer"
        v-model="body"
        :rows="2"
        autosize
        :placeholder="ownerView ? 'Ask the testers a question, or tell them what you changed' : 'Leave a comment'"
        @keydown.meta.enter.prevent="send"
        @keydown.ctrl.enter.prevent="send"
      />
      <div class="flex flex-wrap items-center gap-2">
        <Segmented
          v-if="canSeeInternal && released"
          v-model="visibility"
          size="xs"
          :options="[
            { label: 'Internal', value: 'internal', icon: 'lock' },
            { label: 'Shared with owners', value: 'shared', icon: 'users' },
          ]"
        />
        <span v-else-if="canSeeInternal" class="inline-flex items-center gap-1 text-xs text-muted"><Icon name="lock" :size="12" />Internal to the team until the finding is released.</span>
        <span v-else class="text-xs text-muted">The testers and the other owners of the system see this.</span>
        <span class="flex-1" />
        <Button size="sm" variant="primary" type="submit" :loading="sending" :disabled="!body.trim()" shortcut="Mod+Enter">Comment</Button>
      </div>
    </form>
  </div>
</template>
