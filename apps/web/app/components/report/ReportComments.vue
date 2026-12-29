<script setup lang="ts">
import { Button, EmptyState, Icon, Menu, TextArea, type MenuEntry } from "@flawtrail/ui";

// The team's comments on the report, anchored to text in a section. Report
// comments are internal: system owners never see them.

export interface ReportThread {
  id: string;
  field: string | null;
  quote: string;
  resolved: boolean;
  canResolve: boolean;
  createdAt: string;
  createdBy: { id: string; name: string; kind: string };
  comments: { id: string; body: string; createdAt: string; editedAt: string | null; mine: boolean; author: { id: string; name: string; kind: string } }[];
}

const props = defineProps<{
  threads: ReportThread[];
  /** They couldn't be loaded. */
  failed: boolean;
  again: () => Promise<unknown>;
  sections: { id: string; title: string }[];
  active: string | null;
  canComment: boolean;
  draft: { quote: string; section: string } | null;
  orphaned: Set<string>;
  meId: string | null;
}>();
const emit = defineEmits<{
  select: [id: string];
  submitDraft: [body: string];
  cancelDraft: [];
  reply: [id: string, body: string];
  resolve: [id: string, resolved: boolean];
  remove: [id: string];
  removeComment: [id: string];
}>();

const showResolved = ref(false);
const newBody = ref("");
const replies = reactive<Record<string, string>>({});

const sectionTitle = (id: string | null) => props.sections.find((s) => s.id === id)?.title ?? "Removed section";
const order = computed(() => new Map(props.sections.map((s, i) => [s.id, i])));
// Open threads, grouped by section in report order.
const groups = computed(() => {
  const open = props.threads.filter((t) => !t.resolved);
  const by = new Map<string, ReportThread[]>();
  for (const t of open) {
    const k = t.field ?? "";
    by.set(k, [...(by.get(k) ?? []), t]);
  }
  return [...by.entries()].sort((a, b) => (order.value.get(a[0]) ?? 999) - (order.value.get(b[0]) ?? 999)).map(([id, items]) => ({ id, title: sectionTitle(id), items }));
});
const resolved = computed(() => props.threads.filter((t) => t.resolved));

watch(
  () => props.active,
  (id) => {
    if (!id) return;
    void nextTick(() => document.querySelector(`[data-thread-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  },
);

function submit() {
  if (!newBody.value.trim()) return;
  emit("submitDraft", newBody.value.trim());
  newBody.value = "";
}
function reply(id: string) {
  const b = replies[id]?.trim();
  if (!b) return;
  emit("reply", id, b);
  replies[id] = "";
}
function menu(t: ReportThread): MenuEntry[] {
  return [
    ...(t.canResolve ? [{ label: t.resolved ? "Reopen" : "Resolve", icon: t.resolved ? "message-square-more" : "circle-check", onSelect: () => emit("resolve", t.id, !t.resolved) }] : []),
    ...(t.createdBy.id === props.meId ? [{ label: "Delete thread", icon: "trash-2", danger: true, onSelect: () => emit("remove", t.id) } as MenuEntry] : []),
  ];
}
</script>

<template>
  <div class="flex flex-col gap-3 px-3 py-3">
    <div v-if="draft" :key="draft.quote" class="rounded-lg border border-accent/40 bg-panel p-3 shadow-[0_0_0_3px_var(--sk-accent-soft)]">
      <p class="mb-1.5 text-2xs font-medium uppercase tracking-wide text-faint">{{ draft.section }}</p>
      <p v-if="draft.quote" class="mb-2 line-clamp-3 border-l-2 border-attention pl-2 text-xs text-muted">{{ draft.quote }}</p>
      <TextArea v-model="newBody" :rows="3" autofocus autosize aria-label="Comment" placeholder="Write a comment for the team" @keydown.ctrl.enter="submit" @keydown.meta.enter="submit" />
      <div class="mt-2 flex justify-end gap-2">
        <Button size="xs" variant="ghost" @click="emit('cancelDraft')">Cancel</Button>
        <Button size="xs" variant="primary" shortcut="Mod+Enter" :disabled="!newBody.trim()" @click="submit">Comment</Button>
      </div>
    </div>

    <LoadFailed v-if="failed" title="Couldn't load the comments" :again="again" compact />
    <EmptyState
      v-else-if="!groups.length && !draft"
      compact
      icon="message-square"
      title="No open comments"
      :description="canComment ? 'Select text in a section and choose Comment in the toolbar. Only the testing team can see report comments.' : undefined"
    />

    <div v-for="g in groups" :key="g.id" class="flex flex-col gap-2">
      <p class="truncate px-1 text-2xs font-medium uppercase tracking-wide text-faint">{{ g.title }}</p>
      <article
        v-for="t in g.items"
        :key="t.id"
        :data-thread-card="t.id"
        class="cursor-pointer rounded-lg border bg-panel p-3 transition-colors"
        :class="t.id === active ? 'border-attention shadow-[0_0_0_3px_var(--sk-attention-soft)]' : 'border-line hover:border-line-strong'"
        @click="emit('select', t.id)"
      >
        <button v-if="t.id !== active" type="button" class="mb-2 text-xs font-medium text-accent not-focus-visible:sr-only" @click.stop="emit('select', t.id)">Open this comment</button>
        <p v-if="t.quote" class="mb-2.5 line-clamp-2 border-l-2 pl-2 text-xs" :class="orphaned.has(t.id) ? 'border-line-strong text-faint line-through' : 'border-attention text-muted'" :title="orphaned.has(t.id) ? 'The commented text was removed' : undefined">
          {{ t.quote }}
        </p>
        <div v-for="(c, i) in t.comments" :key="c.id" :class="i > 0 && 'mt-3 border-t border-line pt-3'">
          <div class="flex items-center gap-2">
            <PersonCard :person="c.author" @click.stop />
            <span class="shrink-0 text-xs text-faint" :title="fullDate(c.createdAt)">{{ timeAgo(c.createdAt) }}</span>
            <Menu v-if="i === 0 && canComment && t.canResolve" :items="menu(t)" placement="bottom-end">
              <button type="button" class="ml-auto grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-hover" aria-label="Thread actions" @click.stop><Icon name="ellipsis" :size="14" /></button>
            </Menu>
            <button v-else-if="c.mine && i > 0" type="button" class="ml-auto grid size-6 shrink-0 place-items-center rounded text-faint hover:bg-hover hover:text-ink" aria-label="Delete comment" @click.stop="emit('removeComment', c.id)">
              <Icon name="x" :size="13" />
            </button>
          </div>
          <p class="mt-1.5 whitespace-pre-wrap pl-7 text-sm leading-relaxed text-ink-2">{{ c.body }}</p>
        </div>
        <div v-if="canComment && t.id === active" class="mt-3 flex items-end gap-2 border-t border-line pt-3" @click.stop>
          <TextArea v-model="replies[t.id]" :rows="1" autosize aria-label="Reply" placeholder="Reply" class="flex-1" @keydown.ctrl.enter="reply(t.id)" @keydown.meta.enter="reply(t.id)" />
          <Button size="xs" variant="secondary" :disabled="!replies[t.id]?.trim()" @click="reply(t.id)">Reply</Button>
          <Button v-if="t.canResolve" size="xs" variant="ghost" icon="check" @click="emit('resolve', t.id, true)">Resolve</Button>
        </div>
      </article>
    </div>

    <button v-if="resolved.length" type="button" class="flex items-center gap-1.5 px-1 text-xs text-muted hover:text-ink" :aria-expanded="showResolved" @click="showResolved = !showResolved">
      <Icon :name="showResolved ? 'chevron-down' : 'chevron-right'" :size="13" />
      {{ plural(resolved.length, "resolved thread") }}
    </button>
    <template v-if="showResolved">
      <article v-for="t in resolved" :key="t.id" class="rounded-lg border border-line bg-panel/60 p-3">
        <p class="mb-1 truncate text-2xs uppercase tracking-wide text-faint">{{ sectionTitle(t.field) }}</p>
        <p v-if="t.quote" class="mb-1.5 line-clamp-1 text-xs text-faint">{{ t.quote }}</p>
        <p class="line-clamp-2 text-sm text-muted">{{ t.comments[0]?.body }}</p>
        <div class="mt-2 flex items-center gap-2 text-xs text-faint">
          {{ t.comments[0]?.author.name }}
          <button v-if="canComment && t.canResolve" type="button" class="ml-auto hover:text-ink" @click="emit('resolve', t.id, false)">Reopen</button>
        </div>
      </article>
    </template>
  </div>
</template>
