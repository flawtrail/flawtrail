<script setup lang="ts">
import { NARRATIVE_FIELDS } from "@flawtrail/core";
import { Avatar, Button, Dialog, Icon, Menu, Segmented, TextArea, TextButton, Tooltip, type MenuEntry } from "@flawtrail/ui";
import type { Said } from "~/utils/discussion";
import type { FindingThread, ThreadComment, ThreadDraft } from "~/utils/finding-types";

// Talking about a finding: one line through everything that was said. Internal
// threads stay with the testing team; shared threads (only once the finding is
// released) are where testers and system owners talk. Owners only ever see
// shared threads. Where both are in the line, the internal ones stand out.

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
const line = computed(() => inOneLine(shown.value, props.threads));
const mixed = computed(() => new Set(shown.value.map((t) => t.visibility)).size > 1);
/** How what only the team can read looks. A pale tint is lost on a light page, so there it is a line. */
const INTERNAL = "bg-panel ring-1 ring-inset ring-attention/80 dark:bg-attention-soft/50 dark:ring-0";
const standsOut = (t: FindingThread) => mixed.value && t.visibility === "internal";
const newDay = (i: number) => !i || dayKey(line.value[i]!.comment.createdAt) !== dayKey(line.value[i - 1]!.comment.createdAt);
function dayName(iso: string): string {
  const ago = -daysFrom(iso);
  if (ago === 0 || ago === 1) return ago ? "Yesterday" : "Today";
  const thisYear = dayKey(iso).slice(0, 4) === dayKey(clock().now).slice(0, 4);
  return formatDate(iso, { weekday: "long", day: "numeric", month: "long", ...(!thisYear && { year: "numeric" }) });
}
async function goTo(c: ThreadComment) {
  if (!line.value.some((s) => s.comment.id === c.id)) showResolved.value = true;
  await nextTick();
  document.getElementById(`comment-${c.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ── New thread ──────────────────────────────────────────────────────
const draft = ref<ThreadDraft>({ field: "", quote: "" });
const body = ref("");
const visibility = ref<"internal" | "shared">(props.canSeeInternal ? "internal" : "shared");
/** What you write now is only for the team, in a line where owners read along. */
const writesInternal = computed(() => props.canSeeInternal && props.released && visibility.value === "internal");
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
  toast.success("Conversation deleted.");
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

// ── Sharing an internal comment after all ───────────────────────────
const asking = ref(false);
const chosen = ref<Said | null>(null);
/** The owners are told that it answers something, but not what. */
const answersInternal = computed(() => props.threads.some((t) => t.visibility === "internal" && t.comments.some((c) => c.id === chosen.value?.answers?.id)));
const sharing = ref(false);
function askToShare(s: Said) {
  chosen.value = s;
  asking.value = true;
}
async function share() {
  if (!chosen.value || sharing.value) return;
  sharing.value = true;
  try {
    await api(`/api/comments/${chosen.value.comment.id}/share`, { method: "POST" });
    asking.value = false;
    toast.success("Shared with the owners and assignees.");
  } finally {
    sharing.value = false;
    emit("changed");
  }
}

const { user } = useMe();
function commentMenu(s: Said): MenuEntry[] {
  const { comment: c, thread: t, first } = s;
  return [
    ...(c.mine
      ? [
          { label: "Edit", icon: "pencil-line", onSelect: () => startEdit(c) },
          ...(t.visibility === "internal" && props.released && props.canComment ? [{ label: "Share with owners and assignees", icon: "users", onSelect: () => askToShare(s) }] : []),
          { label: "Delete comment", icon: "trash-2", danger: true, onSelect: () => void deleteComment(c) },
        ]
      : []),
    ...(first && t.comments.length > 1 && t.createdBy.id === user.value?.id ? [{ label: "Delete with replies", icon: "trash-2", danger: true, onSelect: () => void deleteThread(t) }] : []),
  ];
}

defineExpose({ start });
</script>

<template>
  <div ref="root" class="flex flex-col gap-4">
    <p v-if="!threads.length && !canComment" class="text-sm text-faint">No discussion yet.</p>

    <div v-if="resolved.length || (shown.length && !mixed && !ownerView)" class="flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <span v-if="shown.length && !mixed && !ownerView" :class="['inline-flex items-center gap-1.5', shown[0]!.visibility === 'shared' ? 'font-medium text-accent' : 'text-muted']">
        <Icon :name="shown[0]!.visibility === 'shared' ? 'users' : 'lock'" :size="13" />{{ shown[0]!.visibility === "shared" ? "Shared with owners and assignees" : "Internal: only the team can read this" }}
      </span>
      <TextButton v-if="resolved.length" @click="showResolved = !showResolved">{{ showResolved ? "Hide resolved" : `Show ${resolved.length} resolved` }}</TextButton>
    </div>

    <div>
      <ol v-if="line.length" class="relative">
        <!-- It goes on to your own picture, or ends with the last comment. -->
        <span :class="['absolute left-[15px] top-2 w-px bg-line-strong', canComment ? 'bottom-0' : 'bottom-3']" aria-hidden="true" />
        <li v-for="(s, i) in line" :id="`comment-${s.comment.id}`" :key="s.comment.id" class="scroll-mt-16">
          <p v-if="newDay(i)" :class="['relative flex items-center pl-[46px] text-xs font-medium text-muted', i ? 'pb-2 pt-3' : 'pb-2']">
            <span class="absolute left-[11px] size-[9px] rounded-full border-2 border-line-strong bg-bg" aria-hidden="true" />{{ dayName(s.comment.createdAt) }}
          </p>
          <article class="group/c flex gap-1">
            <span :class="['relative mt-1 h-fit shrink-0 rounded-full bg-bg ring-4 ring-bg', s.thread.resolved && '*:grayscale']">
              <template v-if="s.comment.from">
                <Avatar :name="writer(s.comment).name" :size="32" />
                <span class="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full bg-panel text-muted ring-1 ring-line" aria-hidden="true"><Icon name="blocks" :size="10" /></span>
              </template>
              <PersonAvatar v-else :person="s.comment.author" :size="32" />
            </span>
            <div :class="['mb-3 min-w-0 flex-1 rounded-lg px-2.5 py-2', standsOut(s.thread) && INTERNAL, s.thread.resolved && 'sk-past']">
              <div class="flex items-start gap-2">
                <p class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span v-if="s.comment.from" class="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{{ writer(s.comment).name }}</span>
                  <PersonCard v-else :person="s.comment.author" class="text-sm font-semibold text-ink hover:underline">{{ s.comment.author.name }}</PersonCard>
                  <span v-if="s.comment.from" class="text-xs text-muted [overflow-wrap:anywhere]">{{ writer(s.comment).place }}</span>
                  <time class="text-xs text-muted" :datetime="s.comment.createdAt" :title="fullDate(s.comment.createdAt)">{{ formatTime(s.comment.createdAt) }}</time>
                  <span v-if="s.comment.editedAt" class="text-xs text-muted" :title="`Edited ${fullDate(s.comment.editedAt)}`">edited</span>
                  <span v-if="s.comment.sharedAt" class="text-xs text-muted" :title="`Internal until it was shared with the owners and assignees, ${fullDate(s.comment.sharedAt)}`">was internal</span>
                  <span v-if="standsOut(s.thread)" class="inline-flex items-center gap-1 self-center text-xs font-medium text-warning"><Icon name="lock" :size="12" />Internal</span>
                  <span v-if="s.first && s.thread.resolved" class="inline-flex items-center gap-1 self-center text-xs font-medium text-success"><Icon name="circle-check" :size="12" />Resolved</span>
                </p>
                <Menu v-if="commentMenu(s).length" :items="commentMenu(s)" placement="bottom-end">
                  <Button variant="ghost" size="xs" square icon="ellipsis" class="-my-0.5 opacity-0 pointer-coarse:-my-2 pointer-coarse:size-9 pointer-coarse:opacity-100 group-hover/c:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label="Comment actions" />
                </Menu>
              </div>

              <p v-if="s.comment.answersInternal" class="mt-1 text-xs text-muted">Replies to an internal comment</p>
              <button v-else-if="s.answers && s.apart" type="button" class="mt-1 block max-w-full truncate text-xs text-muted hover:text-ink" @click="goTo(s.answers)">Replies to {{ writer(s.answers).name }}: “{{ s.answers.body }}”</button>
              <div v-if="s.first && (s.thread.field || s.thread.quote)" class="mt-1.5 text-sm text-muted">
                <p v-if="s.thread.field" class="text-xs">On {{ fieldLabel(s.thread.field).toLowerCase() }}</p>
                <blockquote v-if="s.thread.quote" class="mt-1 border-l-2 border-line-strong pl-3 italic [overflow-wrap:anywhere]">{{ s.thread.quote }}</blockquote>
              </div>

              <form v-if="editing === s.comment.id" class="mt-1.5 flex flex-col gap-2" @submit.prevent="saveEdit(s.comment)">
                <TextArea v-model="editBody" aria-label="Comment" :rows="2" autosize autofocus @keydown.meta.enter.prevent="saveEdit(s.comment)" @keydown.ctrl.enter.prevent="saveEdit(s.comment)" @keydown.esc.stop="editing = null" />
                <div class="flex gap-2">
                  <Button size="xs" variant="primary" type="submit">Save</Button>
                  <Button size="xs" variant="ghost" @click="editing = null">Cancel</Button>
                </div>
              </form>
              <div v-else class="mt-1 flex flex-col gap-2 text-sm leading-relaxed text-ink-2">
                <p v-for="(text, k) in paragraphs(s.comment.body)" :key="k" class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ text }}</p>
              </div>

              <template v-if="canComment && s.last">
                <form v-if="replying === s.thread.id" class="mt-2.5 flex flex-col gap-2" @submit.prevent="sendReply(s.thread)">
                  <TextArea v-model="reply" :rows="2" autosize autofocus aria-label="Reply" placeholder="Reply" @keydown.meta.enter.prevent="sendReply(s.thread)" @keydown.ctrl.enter.prevent="sendReply(s.thread)" @keydown.esc.stop="replying = null" />
                  <div class="flex flex-wrap items-center gap-2">
                    <Button size="xs" variant="primary" type="submit" :disabled="!reply.trim()" shortcut="Mod+Enter">Reply</Button>
                    <Button size="xs" variant="ghost" @click="replying = null">Cancel</Button>
                    <span v-if="s.thread.outside" class="text-xs text-muted">Your reply is only visible in Flawtrail, not in the system this came from.</span>
                    <span v-else-if="!ownerView && s.thread.visibility === 'shared'" class="inline-flex items-center gap-1 text-xs text-muted"><Icon name="users" :size="12" />Owners and assignees see this too.</span>
                  </div>
                </form>
                <p v-else class="mt-1.5 flex gap-4">
                  <TextButton class="pointer-coarse:py-1.5" @click="(replying = s.thread.id), (reply = '')">Reply</TextButton>
                  <TextButton v-if="s.thread.canResolve" class="pointer-coarse:py-1.5" @click="setResolved(s.thread, !s.thread.resolved)">{{ s.thread.resolved ? "Reopen" : "Resolve" }}</TextButton>
                </p>
              </template>
            </div>
          </article>
        </li>
      </ol>

      <div v-if="canComment" class="relative flex gap-1">
        <span class="relative mt-1 h-fit shrink-0 rounded-full bg-bg ring-4 ring-bg"><PersonAvatar :person="{ name: user?.name ?? '' }" :size="32" /></span>
        <form :class="['flex min-w-0 flex-1 flex-col gap-2 rounded-lg px-2.5 py-2', writesInternal && INTERNAL]" @submit.prevent="send">
          <div v-if="draft.quote || draft.field" class="flex items-start gap-2 rounded-md bg-sunken px-2.5 py-1.5 text-xs text-muted">
            <Icon name="quote" :size="13" class="mt-0.5 shrink-0" />
            <span class="min-w-0 flex-1">
              <span v-if="draft.field">On {{ fieldLabel(draft.field).toLowerCase() }}<template v-if="draft.quote">: </template></span>
              <span v-if="draft.quote" class="italic">“{{ draft.quote.length > 160 ? `${draft.quote.slice(0, 160)}…` : draft.quote }}”</span>
            </span>
            <button type="button" class="-m-1 grid size-6 place-items-center rounded hover:bg-hover hover:text-ink" aria-label="Don't quote" @click="draft = { field: '', quote: '' }"><Icon name="x" :size="12" /></button>
          </div>
          <TextArea
            ref="composer"
            v-model="body"
            aria-label="Comment"
            :rows="2"
            autosize
            :placeholder="ownerView ? 'Ask the testers a question or tell them what you changed' : 'Leave a comment'"
            @keydown.meta.enter.prevent="send"
            @keydown.ctrl.enter.prevent="send"
          />
          <div class="flex flex-wrap items-center gap-2">
            <Segmented
              v-if="canSeeInternal && released"
              v-model="visibility"
              size="xs"
              aria-label="Who can see the comment"
              :options="[
                { label: 'Internal', value: 'internal', icon: 'lock' },
                { label: 'Owners and assignees', value: 'shared', icon: 'users', title: 'The system\'s owners, the assignees and the testing team' },
              ]"
            />
            <span v-else-if="canSeeInternal" class="inline-flex items-center gap-1 text-xs text-muted"><Icon name="lock" :size="12" />Only the testing team can see this until the finding is released.</span>
            <span v-else class="text-xs text-muted">Visible to the testers, owners and assignees.</span>
            <span class="flex-1" />
            <Button size="sm" variant="primary" type="submit" :loading="sending" :disabled="!body.trim()" shortcut="Mod+Enter">Comment</Button>
          </div>
        </form>
      </div>
    </div>

    <Dialog v-model:open="asking" title="Share this comment with the owners and assignees?" description="They can then read and reply to it. Other internal comments stay internal.">
      <div v-if="chosen" class="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-md bg-sunken px-3 py-2.5 text-sm leading-relaxed text-ink-2">
        <p v-if="answersInternal" class="text-xs text-muted">Replies to an internal comment</p>
        <div v-if="chosen.first && (chosen.thread.field || chosen.thread.quote)" class="text-muted">
          <p v-if="chosen.thread.field" class="text-xs">On {{ fieldLabel(chosen.thread.field).toLowerCase() }}</p>
          <blockquote v-if="chosen.thread.quote" class="mt-1 border-l-2 border-line-strong pl-3 italic [overflow-wrap:anywhere]">{{ chosen.thread.quote }}</blockquote>
        </div>
        <p v-for="(text, k) in paragraphs(chosen.comment.body)" :key="k" class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ text }}</p>
      </div>
      <p v-if="answersInternal" class="mt-2.5 text-xs text-muted">They see that it is a reply to an internal comment, but not what that comment says or who wrote it.</p>
      <template #footer>
        <Button @click="asking = false">Cancel</Button>
        <Button variant="primary" icon="users" :loading="sharing" @click="share">Share</Button>
      </template>
    </Dialog>
  </div>
</template>
